-- Email campaigns staff send from the Staff page (owner function). One row per campaign: what was written,
-- who it went to, and how far sending got. Recipients are never stored here. Each send call picks the next
-- members after `last_id` (ordered by subscriber id) and re-checks that they are still active, so anyone who
-- unsubscribes mid-send is skipped. RLS on, no policies: only the service role inside functions touches it.
create table if not exists public.staff_campaigns (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  sent_by uuid references public.subscribers(id) on delete set null,
  subject text not null check (char_length(subject) between 2 and 140),
  body text not null check (char_length(body) between 10 and 5000),
  button_label text check (button_label is null or char_length(button_label) <= 40),
  button_url text check (button_url is null or button_url ~ '^https://'),
  audience jsonb not null,
  total int not null default 0,
  sent int not null default 0,
  failed int not null default 0,
  last_id uuid,
  status text not null default 'sending' check (status in ('sending', 'paused', 'sent', 'cancelled')),
  finished_at timestamptz
);
create index if not exists staff_campaigns_created on public.staff_campaigns (created_at desc);
alter table public.staff_campaigns enable row level security;
revoke all on public.staff_campaigns from anon, authenticated;

-- Claim the next batch: moves last_id forward only if nobody else moved it first, so two open tabs
-- can never send the same people twice. Returns true when this caller got the batch.
create or replace function public.staff_campaign_claim(p_id uuid, p_from uuid, p_to uuid) returns boolean
language sql security definer set search_path = public as $$
  with u as (
    update public.staff_campaigns set last_id = p_to
    where id = p_id and status = 'sending' and last_id is not distinct from p_from
    returning 1
  ) select exists (select 1 from u);
$$;

-- Add this batch's results. Atomic, so counts stay right even if two calls finish together.
create or replace function public.staff_campaign_tally(p_id uuid, p_sent int, p_failed int) returns void
language sql security definer set search_path = public as $$
  update public.staff_campaigns set sent = sent + greatest(p_sent, 0), failed = failed + greatest(p_failed, 0) where id = p_id;
$$;

revoke execute on function public.staff_campaign_claim(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.staff_campaign_tally(uuid, int, int) from public, anon, authenticated;

-- Staff morning summary: one email to the staff list at 8 AM Central (14:00 UTC; 7 AM during daylight time).
-- Same pattern as the email runner: pg_cron calls the owner function with the shared runner secret.
create or replace function public.run_staff_digest() returns void
language plpgsql as $$
declare
  url text := (select value #>> '{}' from public.settings where key = 'functions_url') || '/owner';
  secret text := (select value #>> '{}' from public.settings where key = 'runner_secret');
begin
  if url is null or secret is null then return; end if;
  perform net.http_post(url := url, headers := jsonb_build_object('x-runner-secret', secret, 'Content-Type', 'application/json'), body := '{"a":"digest"}'::jsonb);
end $$;
select cron.unschedule('staff-digest') where exists (select 1 from cron.job where jobname = 'staff-digest');
select cron.schedule('staff-digest', '0 14 * * *', 'select public.run_staff_digest()');
