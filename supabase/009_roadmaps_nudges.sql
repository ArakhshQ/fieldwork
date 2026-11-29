-- Fieldwork: experience roadmaps for students, and group messages ("nudges")
-- from school offices. Run after 008_admin_contracts.sql. Safe to re-run.
--
-- Roadmaps: each student's semester-by-semester plan, synced across devices.
-- Nudges: staff write to a group of their students (by class year, major and
-- what they've done so far). Staff see only how many students are in the group
-- (at least 5) and how many read it, never who.

-- Roadmaps ----------------------------------------------------------------------
create table if not exists public.roadmaps (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null check (pg_column_size(data) <= 60000),
  updated_at timestamptz not null default now()
);
alter table public.roadmaps enable row level security;
grant select, insert, update, delete on public.roadmaps to authenticated;
revoke all on public.roadmaps from anon;
drop policy if exists "own roadmap" on public.roadmaps;
create policy "own roadmap" on public.roadmaps for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Roadmap activity counts for the school dashboard, like other steps.
alter table public.school_events drop constraint if exists school_events_kind_check;
alter table public.school_events add constraint school_events_kind_check
  check (kind in ('visit', 'saved', 'scout', 'email_sent', 'reply', 'applied', 'interview', 'offer', 'interested', 'roadmap', 'plan_step', 'nudge_open'));

create or replace function public.school_track(p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  sid uuid;
  today date := (now() at time zone 'utc')::date;
begin
  if uid is null or p_kind not in ('visit', 'saved', 'scout', 'email_sent', 'reply', 'applied', 'interview', 'offer', 'roadmap', 'plan_step') then return; end if;
  select m.school_id into sid from public.school_members m where m.user_id = uid and m.role = 'student';
  if sid is null then return; end if;
  insert into public.school_events (school_id, user_id, day, kind) values (sid, uid, today, p_kind)
    on conflict (school_id, user_id, day, kind)
    do update set count = least(30, public.school_events.count + 1);
end;
$$;
revoke all on function public.school_track(text) from public, anon;
grant execute on function public.school_track(text) to authenticated;

-- Nudges ---------------------------------------------------------------------------
create table if not exists public.school_nudges (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null,
  title text not null check (char_length(title) between 3 and 90),
  body text not null check (char_length(body) between 10 and 600),
  link text check (link is null or (char_length(link) <= 2000 and (link ~ '^https://' or link ~ '^#[a-z/-]+$'))),
  link_label text check (char_length(link_label) <= 40),
  audience jsonb not null default '{}',
  audience_size integer not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists school_nudges_school on public.school_nudges (school_id, created_at desc);
alter table public.school_nudges enable row level security;
revoke all on public.school_nudges from anon, authenticated;

create table if not exists public.school_nudge_recipients (
  nudge_id uuid not null references public.school_nudges (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  seen_at timestamptz,
  clicked_at timestamptz,
  dismissed_at timestamptz,
  primary key (nudge_id, user_id)
);
create index if not exists school_nudge_recipients_user on public.school_nudge_recipients (user_id);
alter table public.school_nudge_recipients enable row level security;
revoke all on public.school_nudge_recipients from anon, authenticated;

-- The students a group message would reach. Filters (all optional):
--   years: ["Junior", "Senior"], majors: ["Biology"],
--   condition: all | no_applications | no_outreach | inactive_30 | no_roadmap
create or replace function public.school_audience(p_school uuid, p_audience jsonb)
returns table (user_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id
  from public.school_members m
  left join public.profiles p on p.id = m.user_id
  where m.school_id = p_school and m.role = 'student'
    and (jsonb_array_length(coalesce(p_audience->'years', '[]')) = 0
         or coalesce(nullif(trim(p.level), ''), 'Not set') in (select jsonb_array_elements_text(p_audience->'years')))
    and (jsonb_array_length(coalesce(p_audience->'majors', '[]')) = 0
         or coalesce(nullif(initcap(trim(p.major)), ''), 'Not set') in (select initcap(trim(x)) from jsonb_array_elements_text(p_audience->'majors') x))
    and case coalesce(p_audience->>'condition', 'all')
      when 'no_applications' then not exists (select 1 from public.school_events e where e.school_id = p_school and e.user_id = m.user_id and e.kind in ('applied', 'interview', 'offer'))
      when 'no_outreach' then not exists (select 1 from public.school_events e where e.school_id = p_school and e.user_id = m.user_id and e.kind = 'email_sent')
      when 'inactive_30' then not exists (select 1 from public.school_events e where e.school_id = p_school and e.user_id = m.user_id and e.day >= (now() at time zone 'utc')::date - 30)
      when 'no_roadmap' then not exists (select 1 from public.roadmaps r where r.user_id = m.user_id)
      else true
    end;
$$;
revoke all on function public.school_audience(uuid, jsonb) from public, anon, authenticated;

create or replace function public.my_staff_school()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.school_id from public.school_members m where m.user_id = auth.uid() and m.role = 'staff';
$$;
revoke all on function public.my_staff_school() from public, anon;

-- How many students a message would reach (staff only). Under 5 shows as 0 with
-- tooSmall, so a group can't be narrowed down to one person.
create or replace function public.school_nudge_preview(p_audience jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  sid uuid := public.my_staff_school();
  n integer;
begin
  if sid is null then raise exception 'Only staff can send messages.'; end if;
  select count(*) into n from public.school_audience(sid, p_audience);
  return jsonb_build_object('count', case when n >= 5 then n else 0 end, 'tooSmall', n < 5);
end;
$$;
revoke all on function public.school_nudge_preview(jsonb) from public, anon;
grant execute on function public.school_nudge_preview(jsonb) to authenticated;

-- Send a message to a group (staff only; at least 5 students; 10 a week).
create or replace function public.school_send_nudge(p_title text, p_body text, p_link text, p_link_label text, p_audience jsonb, p_days integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  sid uuid := public.my_staff_school();
  n integer;
  nid uuid;
  link text := nullif(trim(coalesce(p_link, '')), '');
begin
  if sid is null then raise exception 'Only staff can send messages.'; end if;
  if (select count(*) from public.school_nudges where school_id = sid and created_at > now() - interval '7 days') >= 10 then
    raise exception 'You can send up to 10 messages a week.';
  end if;
  select count(*) into n from public.school_audience(sid, p_audience);
  if n < 5 then raise exception 'Choose a group of at least 5 students.'; end if;
  insert into public.school_nudges (school_id, author_id, title, body, link, link_label, audience, audience_size, expires_at)
    values (sid, auth.uid(), trim(p_title), trim(p_body), link, nullif(trim(coalesce(p_link_label, '')), ''),
            coalesce(p_audience, '{}'), n, now() + make_interval(days => greatest(1, least(coalesce(p_days, 14), 60))))
    returning id into nid;
  insert into public.school_nudge_recipients (nudge_id, user_id)
    select nid, a.user_id from public.school_audience(sid, p_audience) a;
  return jsonb_build_object('id', nid, 'sent', n);
end;
$$;
revoke all on function public.school_send_nudge(text, text, text, text, jsonb, integer) from public, anon;
grant execute on function public.school_send_nudge(text, text, text, text, jsonb, integer) to authenticated;

-- Sent messages with totals: reached, read, opened the link (staff only).
create or replace function public.school_nudges_sent()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb) from (
    select n.id, n.title, n.body, n.link, n.link_label as "linkLabel", n.audience, n.audience_size as reached,
      n.created_at, n.expires_at as "expiresAt",
      (select count(*) from public.school_nudge_recipients r where r.nudge_id = n.id and r.seen_at is not null) as read,
      (select count(*) from public.school_nudge_recipients r where r.nudge_id = n.id and r.clicked_at is not null) as clicked
    from public.school_nudges n
    where n.school_id = public.my_staff_school()
    order by n.created_at desc limit 100
  ) x;
$$;
revoke all on function public.school_nudges_sent() from public, anon;
grant execute on function public.school_nudges_sent() to authenticated;

-- A student's current messages.
create or replace function public.my_nudges()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb) from (
    select n.id, n.title, n.body, n.link, n.link_label as "linkLabel", n.created_at, s.name as school
    from public.school_nudge_recipients r
    join public.school_nudges n on n.id = r.nudge_id
    join public.schools s on s.id = n.school_id
    where r.user_id = auth.uid() and r.dismissed_at is null and n.expires_at > now()
    order by n.created_at desc limit 5
  ) x;
$$;
revoke all on function public.my_nudges() from public, anon;
grant execute on function public.my_nudges() to authenticated;

-- A student read, opened or dismissed a message.
create or replace function public.nudge_mark(p_nudge uuid, p_action text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.school_nudge_recipients set
    seen_at = coalesce(seen_at, now()),
    clicked_at = case when p_action = 'click' then coalesce(clicked_at, now()) else clicked_at end,
    dismissed_at = case when p_action = 'dismiss' then now() else dismissed_at end
  where nudge_id = p_nudge and user_id = auth.uid();
end;
$$;
revoke all on function public.nudge_mark(uuid, text) from public, anon;
grant execute on function public.nudge_mark(uuid, text) to authenticated;

-- The dashboard also counts roadmaps (same as 007, plus the roadmap totals).
create or replace function public.school_dashboard(p_days integer default 90)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  s public.schools;
  since date;
  mo text := to_char(now() at time zone 'utc', 'YYYY-MM');
  out jsonb;
begin
  select sc.* into s from public.school_members m join public.schools sc on sc.id = m.school_id
    where m.user_id = uid and m.role = 'staff';
  if not found then raise exception 'Only staff can see the dashboard.'; end if;
  since := (now() at time zone 'utc')::date - greatest(7, least(coalesce(p_days, 90), 400));

  with students as (
    select m.user_id,
      coalesce(nullif(initcap(trim(p.major)), ''), 'Not set') as major,
      coalesce(nullif(trim(p.level), ''), 'Not set') as year
    from public.school_members m left join public.profiles p on p.id = m.user_id
    where m.school_id = s.id and m.role = 'student'
  ),
  ev as (
    select e.user_id, e.kind, e.count, e.day from public.school_events e
    where e.school_id = s.id and e.day >= since
  ),
  per_student as (
    select st.user_id, st.major, st.year,
      bool_or(ev.user_id is not null) as active,
      coalesce(sum(ev.count) filter (where ev.kind = 'email_sent'), 0) as emails,
      coalesce(sum(ev.count) filter (where ev.kind = 'reply'), 0) as replies,
      coalesce(sum(ev.count) filter (where ev.kind = 'applied'), 0) as applied,
      coalesce(sum(ev.count) filter (where ev.kind = 'interview'), 0) as interviews,
      coalesce(sum(ev.count) filter (where ev.kind = 'offer'), 0) as offers,
      coalesce(sum(ev.count) filter (where ev.kind = 'scout'), 0) as scouts
    from students st left join ev on ev.user_id = st.user_id
    group by st.user_id, st.major, st.year
  )
  select jsonb_build_object(
    'school', jsonb_build_object('name', s.name, 'plan', s.plan, 'seats', s.seats, 'startsOn', s.starts_on, 'endsOn', s.ends_on, 'active', public.school_is_active(s)),
    'since', since,
    'people', jsonb_build_object(
      'students', (select count(*) from students),
      'faculty', (select count(*) from public.school_members where school_id = s.id and role = 'faculty'),
      'staff', (select count(*) from public.school_members where school_id = s.id and role = 'staff')),
    'totals', (select jsonb_build_object(
      'active', count(*) filter (where active),
      'emails', sum(emails), 'replies', sum(replies), 'applied', sum(applied),
      'interviews', sum(interviews), 'offers', sum(offers), 'scouts', sum(scouts),
      'studentsWithOffer', count(*) filter (where offers > 0),
      'studentsWithInterview', count(*) filter (where interviews > 0)) from per_student),
    'weekly', coalesce((select jsonb_agg(w order by w.week) from (
      select date_trunc('week', ev.day)::date as week,
        count(distinct ev.user_id) as active,
        coalesce(sum(ev.count) filter (where ev.kind = 'email_sent'), 0) as emails,
        coalesce(sum(ev.count) filter (where ev.kind = 'reply'), 0) as replies,
        coalesce(sum(ev.count) filter (where ev.kind = 'applied'), 0) as applied,
        coalesce(sum(ev.count) filter (where ev.kind = 'interview'), 0) as interviews,
        coalesce(sum(ev.count) filter (where ev.kind = 'offer'), 0) as offers
      from ev join students st on st.user_id = ev.user_id
      group by 1) w), '[]'::jsonb),
    'byMajor', coalesce((select jsonb_agg(x order by x.students desc) from (
      select g as name, count(*) as students, count(*) filter (where active) as active,
        sum(emails) as emails, sum(replies) as replies, sum(applied) as applied,
        sum(interviews) as interviews, sum(offers) as offers
      from (select case when count(*) over (partition by major) >= 5 then major else 'Smaller groups' end as g, ps.*
            from per_student ps) t
      group by g) x where x.students >= 5), '[]'::jsonb),
    'byYear', coalesce((select jsonb_agg(x order by x.students desc) from (
      select g as name, count(*) as students, count(*) filter (where active) as active,
        sum(emails) as emails, sum(replies) as replies, sum(applied) as applied,
        sum(interviews) as interviews, sum(offers) as offers
      from (select case when count(*) over (partition by year) >= 5 then year else 'Smaller groups' end as g, ps.*
            from per_student ps) t
      group by g) x where x.students >= 5), '[]'::jsonb),
    'employers', coalesce((select jsonb_agg(e order by e.applied desc nulls last, e.saved desc nulls last, e.found desc nulls last) from (
      select h.employer, h.city, h.state,
        case when count(distinct h.user_id) filter (where h.kind = 'found') >= 3 then count(distinct h.user_id) filter (where h.kind = 'found') end as found,
        case when count(distinct h.user_id) filter (where h.kind = 'saved') >= 3 then count(distinct h.user_id) filter (where h.kind = 'saved') end as saved,
        case when count(distinct h.user_id) filter (where h.kind = 'applied') >= 3 then count(distinct h.user_id) filter (where h.kind = 'applied') end as applied,
        count(distinct h.user_id) as students
      from public.school_employer_hits h
      where h.school_id = s.id and h.day >= since
      group by h.employer, h.city, h.state
      order by count(distinct h.user_id) filter (where h.kind = 'applied') desc,
        count(distinct h.user_id) filter (where h.kind = 'saved') desc, count(distinct h.user_id) desc
      limit 100) e where e.students >= 3), '[]'::jsonb),
    'credits', jsonb_build_object(
      'month', mo,
      'used', coalesce((select credits from public.school_usage where school_id = s.id and month = mo), 0),
      'pool', s.pool_credits + s.extra_credits,
      'extra', s.extra_credits,
      'perStudent', s.student_credits),
    'roadmap', jsonb_build_object(
      'students', (select count(distinct e.user_id) from public.school_events e where e.school_id = s.id and e.kind = 'roadmap'),
      'steps', coalesce((select sum(e.count) from public.school_events e where e.school_id = s.id and e.kind = 'plan_step' and e.day >= since), 0)),
    'board', jsonb_build_object(
      'open', (select count(*) from public.school_posts where school_id = s.id and status = 'open'),
      'interested', (select count(*) from public.school_post_interest i join public.school_posts p on p.id = i.post_id where p.school_id = s.id))
  ) into out;
  return out;
end;
$$;
revoke all on function public.school_dashboard(integer) from public, anon;
grant execute on function public.school_dashboard(integer) to authenticated;
