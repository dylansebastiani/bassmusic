-- Refund safety net. refund_log keeps one row per refund or dispute the site acted on, so staff never get the
-- same alert twice. RLS on with no policies: only the service role (inside functions) touches it.
-- Then a 10 minute timer that calls refund-check, same as cart-reminder.
-- Nothing is cancelled by the timer until the switch is turned on:
--   insert into public.settings (key, value) values ('refund_check_on', 'true') on conflict (key) do update set value = 'true';
-- Set it to 'false' the same way to stop.
create table if not exists public.refund_log (
  key text primary key,
  order_id uuid references public.ticket_orders(id) on delete set null,
  kind text not null check (kind in ('refund','dispute')),
  action text not null check (action in ('cancel','alert')),
  amount_cents int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists refund_log_order on public.refund_log (order_id);
alter table public.refund_log enable row level security;

create or replace function public.run_refund_check() returns void language plpgsql security definer set search_path to 'public' as $$
declare
  url text := (select value #>> '{}' from public.settings where key = 'functions_url') || '/refund-check?a=run';
  secret text := (select value #>> '{}' from public.settings where key = 'runner_secret');
begin
  if url is null or secret is null then return; end if;
  perform net.http_post(url := url, headers := jsonb_build_object('x-runner-secret', secret, 'Content-Type', 'application/json'), body := '{}'::jsonb, timeout_milliseconds := 60000);
end $$;
revoke all on function public.run_refund_check() from public, anon, authenticated;
select cron.unschedule('refund-check') where exists (select 1 from cron.job where jobname = 'refund-check');
select cron.schedule('refund-check', '*/10 * * * *', 'select public.run_refund_check()');
