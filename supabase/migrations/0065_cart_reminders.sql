-- Abandoned-checkout reminders: up to three per person per show (24 hours after, 72 hours after, and in the last
-- 48 hours before the show), each at most once. The cart-reminder function claims a row here
-- before it sends, so two runs can never send the same reminder twice. RLS on with no policies:
-- only the service role (inside the function) touches it. Then a 10 minute timer, same as crm-sync.
-- Nothing sends until the switch is turned on:
--   insert into public.settings (key, value) values ('cart_reminders_on', 'true') on conflict (key) do update set value = 'true';
-- Set it to 'false' the same way to stop.
create table if not exists public.cart_reminders (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  email_lower text not null,
  stage text not null check (stage in ('day1','day3','last')),
  order_id uuid references public.ticket_orders(id) on delete set null,
  status text not null default 'sending' check (status in ('sending','sent','failed')),
  attempts int not null default 1,
  sent_at timestamptz,
  last_error text,
  stop_token uuid not null default gen_random_uuid() unique,
  stopped_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id, email_lower, stage)
);
create index if not exists cart_reminders_email on public.cart_reminders (email_lower);
alter table public.cart_reminders enable row level security;

create or replace function public.run_cart_reminder() returns void language plpgsql security definer set search_path to 'public' as $$
declare
  url text := (select value #>> '{}' from public.settings where key = 'functions_url') || '/cart-reminder?a=run';
  secret text := (select value #>> '{}' from public.settings where key = 'runner_secret');
begin
  if url is null or secret is null then return; end if;
  perform net.http_post(url := url, headers := jsonb_build_object('x-runner-secret', secret, 'Content-Type', 'application/json'), body := '{}'::jsonb, timeout_milliseconds := 120000);
end $$;
revoke all on function public.run_cart_reminder() from public, anon, authenticated;
select cron.unschedule('cart-reminder') where exists (select 1 from cron.job where jobname = 'cart-reminder');
select cron.schedule('cart-reminder', '*/10 * * * *', 'select public.run_cart_reminder()');
