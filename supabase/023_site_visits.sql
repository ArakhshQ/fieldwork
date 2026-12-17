-- Internium: a private count of visits to the website, shown on /admin → Visitors.
-- Run after 022_diamond.sql: Supabase → SQL Editor → New query → paste → Run. Safe to re-run.
--
-- One row per page opened in a real browser (the page itself reports it; crawlers that don't run
-- scripts never do). No cookie, no IP address, no account: "visitor" is a one-way code the server
-- makes from the date, the IP address and the browser's name, so it changes every day and one
-- browser counts once a day. Rows older than 180 days are deleted.

create table if not exists public.site_visits (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  day date not null default ((now() at time zone 'utc')::date),
  visitor text not null,
  path text not null,
  source text not null default 'Direct',
  device text not null default 'computer',
  country text not null default ''
);
create index if not exists site_visits_day on public.site_visits (day, visitor);

alter table public.site_visits enable row level security;
revoke all on public.site_visits from anon, authenticated;

-- One page opened. At most 40 rows a day for one visitor and 5,000 a day in all, so a script
-- hammering the address can't fill the table.
create or replace function public.record_visit(p_visitor text, p_path text, p_source text, p_device text, p_country text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'utc')::date;
begin
  if coalesce(p_visitor, '') = '' or coalesce(p_path, '') = '' then return; end if;
  if (select count(*) from public.site_visits v where v.day = today and v.visitor = p_visitor) >= 40 then return; end if;
  if (select count(*) from public.site_visits v where v.day = today) >= 5000 then return; end if;
  insert into public.site_visits (day, visitor, path, source, device, country)
    values (today, left(p_visitor, 64), left(p_path, 120), left(coalesce(nullif(p_source, ''), 'Direct'), 60),
            left(coalesce(nullif(p_device, ''), 'computer'), 20), left(coalesce(p_country, ''), 2));
  delete from public.site_visits v where v.day < today - 180;
end;
$$;

-- The Visitors tab: a count per day, where visits started, where they came from, and the latest.
-- A "visit" is one visitor on one day; its landing page and source are those of its first page.
create or replace function public.admin_visits(p_days integer default 30)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with span as (
    select (now() at time zone 'utc')::date as today, least(greatest(p_days, 1), 180) as n
  ),
  rows as (
    select v.* from public.site_visits v, span where v.day > span.today - span.n
  ),
  firsts as (
    select distinct on (r.day, r.visitor) r.day, r.visitor, r.at, r.path, r.source, r.device, r.country
      from rows r order by r.day, r.visitor, r.at, r.id
  ),
  visits as (
    select f.*, (select count(*) from rows r where r.day = f.day and r.visitor = f.visitor) as pages from firsts f
  ),
  days as (
    select g::date as day from span, generate_series(span.today - span.n + 1, span.today, interval '1 day') g
  )
  select jsonb_build_object(
    'daily', (select jsonb_agg(jsonb_build_object(
        'day', days.day,
        'visitors', (select count(*) from visits v where v.day = days.day),
        'pages', (select count(*) from rows r where r.day = days.day)
      ) order by days.day) from days),
    'landing', coalesce((select jsonb_agg(jsonb_build_object('path', t.path, 'visitors', t.n) order by t.n desc, t.path)
        from (select v.path, count(*) as n from visits v group by v.path order by count(*) desc, v.path limit 25) t), '[]'::jsonb),
    'sources', coalesce((select jsonb_agg(jsonb_build_object('source', t.source, 'visitors', t.n) order by t.n desc, t.source)
        from (select v.source, count(*) as n from visits v group by v.source order by count(*) desc, v.source limit 25) t), '[]'::jsonb),
    'devices', coalesce((select jsonb_agg(jsonb_build_object('device', t.device, 'visitors', t.n) order by t.n desc, t.device)
        from (select v.device, count(*) as n from visits v group by v.device) t), '[]'::jsonb),
    'countries', coalesce((select jsonb_agg(jsonb_build_object('country', t.country, 'visitors', t.n) order by t.n desc, t.country)
        from (select v.country, count(*) as n from visits v where v.country <> '' group by v.country order by count(*) desc, v.country limit 25) t), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('at', t.at, 'path', t.path, 'source', t.source, 'device', t.device, 'country', t.country, 'pages', t.pages) order by t.at desc)
        from (select * from visits v order by v.at desc limit 100) t), '[]'::jsonb)
  );
$$;

do $$
declare f text;
begin
  foreach f in array array['record_visit(text, text, text, text, text)', 'admin_visits(integer)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
end $$;
