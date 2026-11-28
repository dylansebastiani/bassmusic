-- Artist pages: subduction.art/a/<slug>. One row per artist (per email), holding only the address.
-- Everything on the page (profile, tracks, shows) is read live from what the artist already has on their pass.
-- RLS on, no policies: only functions (service role) read or write it.
create table if not exists public.artist_pages (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  slug text not null,
  hidden boolean not null default false,   -- staff switch: take a page down without touching the artist's bookings
  created_at timestamptz not null default now()
);
create unique index if not exists artist_pages_email_idx on public.artist_pages (lower(email));
create unique index if not exists artist_pages_slug_idx on public.artist_pages (lower(slug));
alter table public.artist_pages enable row level security;
revoke all on table public.artist_pages from anon, authenticated, public;

-- Every artist who has claimed a pass gets an address now, from the artist name on their latest booking.
-- T.O.F.T.U. passes never count: an artist booked only on T.O.F.T.U. gets no address from this.
-- Same rule as the code: lowercase, letters and numbers, dashes between words, -2 / -3 when a name is taken.
-- A page only shows once the artist is on a published lineup, so making the address early reveals nothing.
with src as (
  select distinct on (lower(email)) lower(email) as email, name
  from public.artist_invites
  where revoked_at is null and claimed_at is not null and email is not null and email <> ''
    and event_id <> '63b511f3-d838-404f-9c2e-5d4b98fbf013'
    and event_id not in (select id from public.events where slug = 'underground')
  order by lower(email), created_at desc
), base as (
  select email,
         coalesce(nullif(left(trim(both '-' from regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g')), 56), ''), 'artist') as b
  from src
), numbered as (
  select email, trim(trailing '-' from b) as b, row_number() over (partition by trim(trailing '-' from b) order by email) as n from base
)
insert into public.artist_pages (email, slug)
select email, case when n = 1 then b else b || '-' || n end
from numbered
on conflict do nothing;
