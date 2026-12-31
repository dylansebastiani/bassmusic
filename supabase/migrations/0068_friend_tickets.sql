-- Send to a friend: a buyer with more than one ticket hands an extra one to a friend, who claims it with a name
-- and email and gets their own QR code. RLS on with no policies: only the service role (inside functions) touches it.
--
-- The ticket stays the same row in the same order, so sales counts, artist credit and refunds don't change.
-- Claiming swaps its code and token, which is what makes the buyer's old QR code stop working at the door.
-- Until a friend claims, nothing about the ticket changes and the buyer's QR code works as always.
--
-- Nothing is offered anywhere until the switch lists a show:
--   insert into public.settings (key, value) values ('friend_tickets_on', '["underground"]') on conflict (key) do update set value = excluded.value;
-- Set it to '[]' the same way to stop. Tickets already claimed keep working.
create table if not exists public.friend_tickets (
  ticket_id uuid primary key references public.tickets(id) on delete cascade,
  order_id uuid not null references public.ticket_orders(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  link text not null unique,             -- long secret in the claim link
  invites int not null default 0,        -- how many times we emailed the claim link
  name text,                             -- the friend, once claimed
  email citext,
  old_token_hash text,                   -- so the buyer's old ticket link can say where the ticket went
  claimed_at timestamptz,
  emailed_at timestamptz,                -- the friend's ticket email
  location_sent_at timestamptz,          -- the friend has the address
  created_at timestamptz not null default now()
);
create index if not exists friend_tickets_order on public.friend_tickets (order_id);
create index if not exists friend_tickets_old on public.friend_tickets (old_token_hash) where old_token_hash is not null;
create index if not exists friend_tickets_email on public.friend_tickets (email) where claimed_at is not null;
alter table public.friend_tickets enable row level security;
revoke all on public.friend_tickets from anon, authenticated;

create or replace function public.friend_tickets_enabled(p_event uuid) returns boolean
language sql stable set search_path = public, extensions as $$
  select exists (select 1 from public.events e join public.companies c on c.id = e.company_id and c.legacy_stripe
                 join public.settings s on s.key = 'friend_tickets_on' and jsonb_typeof(s.value) = 'array' and s.value ? e.slug
                 where e.id = p_event)
$$;

-- Why a ticket can't be handed over right now, or null when it can. The buyer always keeps one.
create or replace function public.friend_ticket_block(p_ticket uuid) returns text
language plpgsql stable set search_path = public, extensions as $$
declare t record; o record;
begin
  select * into t from public.tickets where id = p_ticket;
  if t is null then return 'gone'; end if;
  select * into o from public.ticket_orders where id = t.order_id;
  if not public.friend_tickets_enabled(t.event_id) then return 'off'; end if;
  if o.status <> 'paid' or t.is_comp or t.status <> 'valid' then return 'not_yours'; end if;
  if exists (select 1 from public.friend_tickets f where f.ticket_id = t.id and f.claimed_at is not null) then return 'claimed'; end if;
  if exists (select 1 from public.ticket_scans s where s.ticket_id = t.id) then return 'used'; end if;
  if not exists (select 1 from public.ticket_types y join public.ticket_nights n on n.id = any(y.night_ids)
                 where y.id = t.type_id and coalesce(n.ends_at, n.starts_at + interval '8 hours', now() + interval '1 day') > now()) then return 'over'; end if;
  -- Every other ticket in the order that is already handed over or has a link out.
  if (select count(*) from public.tickets x where x.order_id = t.order_id and x.status = 'valid' and x.id <> t.id
        and not exists (select 1 from public.friend_tickets f where f.ticket_id = x.id)) < 1 then return 'last'; end if;
  return null;
end $$;

-- The buyer opens a claim link for one ticket. Asking again returns the same link.
create or replace function public.friend_start(p_token text) returns jsonb
language plpgsql set search_path = public, extensions as $$
declare t record; why text; l text;
begin
  select id, order_id, event_id into t from public.tickets where token = p_token;
  if t is null then return jsonb_build_object('error', 'gone'); end if;
  perform 1 from public.ticket_orders where id = t.order_id for update;   -- one at a time per order
  why := public.friend_ticket_block(t.id);
  if why is not null then return jsonb_build_object('error', why); end if;
  insert into public.friend_tickets (ticket_id, order_id, event_id, link)
  values (t.id, t.order_id, t.event_id, encode(extensions.gen_random_bytes(24), 'hex')) on conflict (ticket_id) do nothing;
  select link into l from public.friend_tickets where ticket_id = t.id;
  return jsonb_build_object('link', l);
end $$;

-- The friend claims it. Locks the ticket row, which a door scan also needs, so a ticket is either scanned or claimed first.
create or replace function public.friend_claim(p_link text, p_name text, p_email text) returns jsonb
language plpgsql set search_path = public, extensions as $$
declare f record; o record; t record; why text; c text; tok text; em text := lower(btrim(p_email)); fn text;
        s_id uuid; ex uuid; rc text; i int := 0; alpha text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  select * into f from public.friend_tickets where link = p_link;
  if f is null then return jsonb_build_object('error', 'gone'); end if;
  select * into o from public.ticket_orders where id = f.order_id for update;
  select * into t from public.tickets where id = f.ticket_id for update;
  select * into f from public.friend_tickets where link = p_link for update;   -- read again now that we hold the locks
  if f is null then return jsonb_build_object('error', 'gone'); end if;
  if f.claimed_at is not null then
    return jsonb_build_object('error', case when f.email = em then 'again' else 'claimed' end, 'ticket_id', f.ticket_id);
  end if;
  why := public.friend_ticket_block(t.id);
  if why is not null then return jsonb_build_object('error', why); end if;
  if em = lower(o.email::text) then return jsonb_build_object('error', 'same'); end if;

  loop
    c := '';
    for j in 1..8 loop c := c || substr(alpha, 1 + (get_byte(extensions.gen_random_bytes(1), 0) % 32), 1); end loop;
    exit when not exists (select 1 from public.tickets where code = c);
  end loop;
  tok := encode(extensions.gen_random_bytes(24), 'hex');
  update public.friend_tickets set claimed_at = now(), name = btrim(p_name), email = em,
    old_token_hash = encode(extensions.digest(t.token, 'sha256'), 'hex') where ticket_id = t.id;
  update public.tickets set code = c, token = tok, holder_name = btrim(p_name), email = em where id = t.id;

  -- The friend becomes a member the same way a buyer does (see ticket_order_member). It never blocks the ticket.
  begin
    fn := nullif(split_part(btrim(p_name), ' ', 1), '');
    select id into ex from public.subscribers where email = em;
    if ex is null then
      loop
        rc := (select string_agg(substr(alpha, 1 + floor(random() * 32)::int, 1), '') from generate_series(1, 6));
        exit when not exists (select 1 from public.subscribers where referral_code = rc) or i > 5;
        i := i + 1;
      end loop;
      insert into public.subscribers (email, first_name, source, event_id, referral_code, sms_consent)
      values (em, fn, 'friend', t.event_id, rc, false) on conflict (email) do nothing returning id into s_id;
      if s_id is not null then
        insert into public.email_queue (subscriber_id, template_key, priority, send_after) values (s_id, 'welcome', 2, now() + interval '1 day');
      end if;
    else
      update public.subscribers set first_name = coalesce(first_name, fn) where id = ex and status <> 'deleted';
    end if;
  exception when others then raise warning 'friend_claim member: % (ticket %)', sqlerrm, t.id;
  end;
  return jsonb_build_object('ticket_id', t.id, 'token', tok);
end $$;

revoke all on function public.friend_tickets_enabled(uuid) from public, anon, authenticated;
revoke all on function public.friend_ticket_block(uuid) from public, anon, authenticated;
revoke all on function public.friend_start(text) from public, anon, authenticated;
revoke all on function public.friend_claim(text, text, text) from public, anon, authenticated;
grant execute on function public.friend_tickets_enabled(uuid) to service_role;
grant execute on function public.friend_ticket_block(uuid) to service_role;
grant execute on function public.friend_start(text) to service_role;
grant execute on function public.friend_claim(text, text, text) to service_role;

-- Every 15 minutes: friends whose ticket email didn't go out, and the address once it drops. Buyers get theirs from
-- the show's own reveal job, which this doesn't touch. Does nothing when nobody is waiting.
create or replace function public.friend_mail_due() returns setof public.friend_tickets
language sql stable set search_path = public, extensions as $$
  select f.* from public.friend_tickets f
  join public.tickets t on t.id = f.ticket_id and t.status = 'valid'
  join public.events e on e.id = f.event_id
  where f.claimed_at < now() - interval '2 minutes'
    and (f.emailed_at is null or (f.location_sent_at is null and e.address is not null))
    and exists (select 1 from public.ticket_nights n where n.event_id = f.event_id and coalesce(n.ends_at, n.starts_at + interval '8 hours') > now())
$$;
revoke all on function public.friend_mail_due() from public, anon, authenticated;
grant execute on function public.friend_mail_due() to service_role;
create or replace function public.run_friend_mail() returns void language plpgsql security definer set search_path to 'public' as $$
declare
  url text := (select value #>> '{}' from public.settings where key = 'functions_url') || '/friend?a=run';
  secret text := (select value #>> '{}' from public.settings where key = 'runner_secret');
begin
  if url is null or secret is null or not exists (select 1 from public.friend_mail_due()) then return; end if;
  perform net.http_post(url := url, headers := jsonb_build_object('x-runner-secret', secret, 'Content-Type', 'application/json'), body := '{}'::jsonb, timeout_milliseconds := 120000);
end $$;
revoke all on function public.run_friend_mail() from public, anon, authenticated;
select cron.unschedule('friend-mail') where exists (select 1 from cron.job where jobname = 'friend-mail');
select cron.schedule('friend-mail', '*/15 * * * *', 'select public.run_friend_mail()');
