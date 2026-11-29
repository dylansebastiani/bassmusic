-- Unique visitors and rough region for staff Analytics.
-- visitor: an anonymous code that changes every day (a hash of the hashed IP, the browser and the date), so one
-- person counts once a day and can't be followed from day to day. No IP or personal data is stored.
-- region: from the visitor's own time zone setting (for example "Central US"), never from their IP.
alter table public.page_views add column if not exists visitor text;
alter table public.page_views add column if not exists region text;
create index if not exists page_views_created on public.page_views (created_at desc);
