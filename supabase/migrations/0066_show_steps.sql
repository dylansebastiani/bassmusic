-- How far each visit gets on a show page: opened, saw tickets, picked one, started the form, reached payment, bought.
-- visit is a random code the browser makes up for one tab. No name, email, phone or IP is stored here.
-- RLS on with no policies: only the service role (inside functions) reads or writes.
create table if not exists public.show_steps (
  id bigint generated always as identity primary key,
  event_slug text not null,
  visit uuid not null,
  step text not null check (step in ('view','tickets','pick','form','submit','pay','paid','error')),
  detail text not null default '',
  device text not null default 'phone' check (device in ('phone','desktop')),
  source text,
  ref text,
  created_at timestamptz not null default now(),
  unique (event_slug, visit, step, detail)
);
create index if not exists show_steps_created on public.show_steps (created_at desc);
alter table public.show_steps enable row level security;

-- One row per show. A visit counts for the furthest step it reached and every step before it, so the numbers only go down.
create or replace function public.show_step_counts(p_days int default 30) returns table (
  event_slug text, opened bigint, tickets bigint, picked bigint, form bigint, pay bigint, paid bigint,
  phone_opened bigint, phone_paid bigint, picks jsonb, errors jsonb)
language sql stable security definer set search_path to 'public' as $$
  with s as (select * from public.show_steps where created_at > now() - make_interval(days => p_days)),
  v as (
    select s.event_slug, s.visit, bool_or(s.device = 'phone') as phone,
      max(case s.step when 'view' then 1 when 'tickets' then 2 when 'pick' then 3 when 'form' then 4 when 'submit' then 4 when 'pay' then 5 when 'paid' then 6 else 1 end) as r
    from s group by 1, 2),
  d as (select s.event_slug, s.step, s.detail, count(distinct s.visit) as n from s where s.step in ('pick','error') and s.detail <> '' group by 1, 2, 3)
  select v.event_slug, count(*), count(*) filter (where r >= 2), count(*) filter (where r >= 3), count(*) filter (where r >= 4),
    count(*) filter (where r >= 5), count(*) filter (where r >= 6), count(*) filter (where phone), count(*) filter (where phone and r >= 6),
    coalesce((select jsonb_agg(jsonb_build_object('k', d.detail, 'n', d.n) order by d.n desc) from d where d.event_slug = v.event_slug and d.step = 'pick'), '[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object('k', d.detail, 'n', d.n) order by d.n desc) from d where d.event_slug = v.event_slug and d.step = 'error'), '[]'::jsonb)
  from v group by v.event_slug order by 2 desc
$$;
revoke all on function public.show_step_counts(int) from public, anon, authenticated;
grant execute on function public.show_step_counts(int) to service_role;
