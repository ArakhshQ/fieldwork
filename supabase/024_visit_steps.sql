-- Internium: what each visitor did, signed in or not, shown on /admin → Visitors.
-- Run after 023_site_visits.sql: Supabase → SQL Editor → New query → paste → Run. Safe to re-run.
--
-- 023 kept one row per page opened. Now the pages opened inside the app (#discover, #ai/resume…)
-- are rows too, and so is each tool used: its name ("Search: internships, 12 results",
-- "Résumé review", "Saved an opportunity") and how it ended (ok, needs sign-in, needs Pro, limit
-- reached, failed). Nothing typed is kept: no search words, no résumé, no names. The visitor is
-- still the one-way code that changes every day, so a visitor's steps can be followed within a
-- day and never across days. "signed_in" is only a yes or no; the account itself isn't stored.

alter table public.site_visits add column if not exists kind text not null default 'page';
alter table public.site_visits add column if not exists what text not null default '';
alter table public.site_visits add column if not exists result text not null default '';
alter table public.site_visits add column if not exists signed_in boolean not null default false;
create index if not exists site_visits_visitor_at on public.site_visits (day, visitor, at);

-- Several steps from one visitor in one go (the page gathers them for a few seconds).
-- At most 300 rows a day for one visitor and 30,000 a day in all, so a script can't fill the table.
create or replace function public.record_visit_steps(p_visitor text, p_source text, p_device text, p_country text, p_signed_in boolean, p_steps jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'utc')::date;
  s jsonb;
  mine integer;
  everyone integer;
  ago double precision;
begin
  if coalesce(p_visitor, '') = '' or jsonb_typeof(p_steps) is distinct from 'array' then return; end if;
  select count(*) into mine from public.site_visits v where v.day = today and v.visitor = p_visitor;
  select count(*) into everyone from public.site_visits v where v.day = today;
  for s in select e.value from jsonb_array_elements(p_steps) e limit 25 loop
    exit when mine >= 300 or everyone >= 30000;
    if jsonb_typeof(s) is distinct from 'object' or coalesce(s->>'path', '') = '' then continue; end if;
    ago := case when jsonb_typeof(s->'ago') = 'number' then least(greatest((s->>'ago')::double precision, 0), 600000) else 0 end;
    insert into public.site_visits (at, day, visitor, path, source, device, country, kind, what, result, signed_in)
      values (now() - make_interval(secs => ago / 1000.0), today, left(p_visitor, 64), left(s->>'path', 160),
              left(coalesce(nullif(p_source, ''), 'Direct'), 60), left(coalesce(nullif(p_device, ''), 'computer'), 20),
              left(coalesce(p_country, ''), 2),
              case when s->>'kind' = 'tool' then 'tool' else 'page' end,
              left(coalesce(s->>'what', ''), 80), left(coalesce(s->>'result', ''), 30), coalesce(p_signed_in, false));
    mine := mine + 1;
    everyone := everyone + 1;
  end loop;
  delete from public.site_visits v where v.day < today - 180;
end;
$$;

-- The Visitors tab. A "visit" is one visitor on one day; its landing page and source are those of
-- its first page. New: the tools used, where visits ended, and each recent visit step by step.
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
  pagerows as (
    select r.* from rows r where r.kind = 'page'
  ),
  firsts as (
    select distinct on (r.day, r.visitor) r.day, r.visitor, r.at, r.path, r.source, r.device, r.country
      from pagerows r order by r.day, r.visitor, r.at, r.id
  ),
  lasts as (
    select distinct on (r.day, r.visitor) r.day, r.visitor, r.at, r.kind, r.path, r.what, r.result
      from rows r order by r.day, r.visitor, r.at desc, r.id desc
  ),
  visits as (
    select f.*,
           (select count(*) from pagerows r where r.day = f.day and r.visitor = f.visitor) as pages,
           (select count(*) from rows r where r.day = f.day and r.visitor = f.visitor and r.kind = 'tool') as tools,
           (select bool_or(r.signed_in) from rows r where r.day = f.day and r.visitor = f.visitor) as signed_in,
           l.at as last_at, l.kind as last_kind, l.path as last_path, l.what as last_what, l.result as last_result
      from firsts f join lasts l on l.day = f.day and l.visitor = f.visitor
  ),
  toolrows as (
    select r.* from rows r where r.kind = 'tool'
  ),
  days as (
    select g::date as day from span, generate_series(span.today - span.n + 1, span.today, interval '1 day') g
  )
  select jsonb_build_object(
    'daily', (select jsonb_agg(jsonb_build_object(
        'day', days.day,
        'visitors', (select count(*) from visits v where v.day = days.day),
        'pages', (select count(*) from pagerows r where r.day = days.day),
        'tools', (select count(*) from toolrows r where r.day = days.day)
      ) order by days.day) from days),
    'landing', coalesce((select jsonb_agg(jsonb_build_object('path', t.path, 'visitors', t.n) order by t.n desc, t.path)
        from (select v.path, count(*) as n from visits v group by v.path order by count(*) desc, v.path limit 25) t), '[]'::jsonb),
    'sources', coalesce((select jsonb_agg(jsonb_build_object('source', t.source, 'visitors', t.n) order by t.n desc, t.source)
        from (select v.source, count(*) as n from visits v group by v.source order by count(*) desc, v.source limit 25) t), '[]'::jsonb),
    'devices', coalesce((select jsonb_agg(jsonb_build_object('device', t.device, 'visitors', t.n) order by t.n desc, t.device)
        from (select v.device, count(*) as n from visits v group by v.device) t), '[]'::jsonb),
    'countries', coalesce((select jsonb_agg(jsonb_build_object('country', t.country, 'visitors', t.n) order by t.n desc, t.country)
        from (select v.country, count(*) as n from visits v where v.country <> '' group by v.country order by count(*) desc, v.country limit 25) t), '[]'::jsonb),
    -- Each tool: how often it was used, by how many visitors, and how those uses ended.
    -- Searches carry their result count in the name, so they're grouped by the part before the comma.
    'tools', coalesce((select jsonb_agg(jsonb_build_object('tool', t.tool, 'uses', t.uses, 'visitors', t.visitors, 'guests', t.guests,
          'ok', t.ok, 'signin', t.signin, 'pro', t.pro, 'limit', t.lim, 'failed', t.failed) order by t.uses desc, t.tool)
        from (select split_part(r.what, ',', 1) as tool, count(*) as uses,
                     count(distinct r.day::text || r.visitor) as visitors,
                     count(distinct r.day::text || r.visitor) filter (where not r.signed_in) as guests,
                     count(*) filter (where r.result = 'ok') as ok,
                     count(*) filter (where r.result = 'needs sign-in') as signin,
                     count(*) filter (where r.result = 'needs Pro') as pro,
                     count(*) filter (where r.result = 'limit reached') as lim,
                     count(*) filter (where r.result = 'failed') as failed
                from toolrows r group by split_part(r.what, ',', 1) order by count(*) desc limit 40) t), '[]'::jsonb),
    -- The last thing each visit did before leaving.
    'stops', coalesce((select jsonb_agg(jsonb_build_object('kind', t.kind, 'path', t.path, 'what', t.what, 'result', t.result, 'visitors', t.n) order by t.n desc)
        from (select v.last_kind as kind,
                     case when v.last_kind = 'page' then v.last_path else '' end as path,
                     case when v.last_kind = 'tool' then split_part(v.last_what, ',', 1) else '' end as what,
                     case when v.last_kind = 'tool' then v.last_result else '' end as result,
                     count(*) as n
                from visits v group by 1, 2, 3, 4 order by count(*) desc limit 25) t), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('at', t.at, 'path', t.path, 'source', t.source, 'device', t.device, 'country', t.country, 'pages', t.pages) order by t.at desc)
        from (select * from visits v order by v.at desc limit 100) t), '[]'::jsonb),
    -- The latest 80 visits step by step (at most 120 steps each), newest activity first.
    'journeys', coalesce((select jsonb_agg(jsonb_build_object(
          'day', t.day, 'start', t.at, 'end', t.last_at, 'source', t.source, 'device', t.device, 'country', t.country,
          'pages', t.pages, 'tools', t.tools, 'signedIn', coalesce(t.signed_in, false),
          'steps', (select coalesce(jsonb_agg(jsonb_build_object('at', s.at, 'kind', s.kind, 'path', s.path, 'what', s.what, 'result', s.result, 'signedIn', s.signed_in) order by s.at, s.id), '[]'::jsonb)
                      from (select r.* from rows r where r.day = t.day and r.visitor = t.visitor order by r.at, r.id limit 120) s)
        ) order by t.last_at desc)
        from (select * from visits v order by v.last_at desc limit 80) t), '[]'::jsonb)
  );
$$;

do $$
declare f text;
begin
  foreach f in array array['record_visit_steps(text, text, text, text, boolean, jsonb)', 'admin_visits(integer)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
end $$;
