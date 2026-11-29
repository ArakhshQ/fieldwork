-- Fieldwork for Schools: school plans, the campus board, the staff dashboard and
-- the local employer view.
-- Run after 005_free_scout.sql (SQL Editor → New query → paste → Run). Safe to re-run.
--
-- How it works
-- - You add a school with public.create_school(...) (below), run in the SQL Editor.
-- - Students who sign in with an email at one of the school's domains join it
--   automatically and get Pro, paid from the school's monthly credit pool.
-- - Staff (career or research office) see anonymous totals only. Groups with
--   fewer than 5 students are folded together so no one can be singled out.
--   Staff never see a student's name, email, résumé, emails or applications.
-- - Faculty and staff can post openings on the campus board.

-- Schools ---------------------------------------------------------------------
create table if not exists public.schools (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  domains text[] not null check (cardinality(domains) between 1 and 10),
  plan text not null check (plan in ('pilot', 'department', 'campus')),
  seats integer not null check (seats between 1 and 200000),
  student_credits integer not null default 300 check (student_credits between 0 and 1000),
  pool_credits integer not null check (pool_credits >= 0),
  starts_on date not null default (now() at time zone 'utc')::date,
  ends_on date not null,
  created_at timestamptz not null default now()
);
alter table public.schools enable row level security;
revoke all on public.schools from anon, authenticated;

create table if not exists public.school_members (
  school_id uuid not null references public.schools (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'student' check (role in ('student', 'faculty', 'staff')),
  joined_at timestamptz not null default now(),
  primary key (school_id, user_id)
);
create unique index if not exists school_members_one_school on public.school_members (user_id);
alter table public.school_members enable row level security;
revoke all on public.school_members from anon, authenticated;

-- Faculty and staff, by email. Whoever signs in with one of these emails gets
-- that role, whatever their email domain.
create table if not exists public.school_roles (
  school_id uuid not null references public.schools (id) on delete cascade,
  email text not null check (email = lower(email) and email like '%@%' and char_length(email) <= 200),
  role text not null check (role in ('faculty', 'staff')),
  added_at timestamptz not null default now(),
  primary key (school_id, email)
);
alter table public.school_roles enable row level security;
revoke all on public.school_roles from anon, authenticated;

-- AI credits a school's students spent, per month.
create table if not exists public.school_usage (
  school_id uuid not null references public.schools (id) on delete cascade,
  month text not null,
  credits integer not null default 0,
  primary key (school_id, month)
);
alter table public.school_usage enable row level security;
revoke all on public.school_usage from anon, authenticated;

-- Student activity, one row per student, day and kind. Only the dashboard
-- function reads it, and it only returns totals.
create table if not exists public.school_events (
  school_id uuid not null references public.schools (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('visit', 'saved', 'scout', 'email_sent', 'reply', 'applied', 'interview', 'offer', 'interested')),
  count integer not null default 1,
  primary key (school_id, user_id, day, kind)
);
alter table public.school_events enable row level security;
revoke all on public.school_events from anon, authenticated;

-- Which local employers students found, saved and applied to.
create table if not exists public.school_employer_hits (
  school_id uuid not null references public.schools (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  employer text not null check (char_length(employer) between 1 and 120),
  city text not null default '' check (char_length(city) <= 80),
  state text not null default '' check (char_length(state) <= 40),
  kind text not null check (kind in ('found', 'saved', 'applied')),
  day date not null default (now() at time zone 'utc')::date,
  primary key (school_id, employer, city, state, kind, user_id)
);
alter table public.school_employer_hits enable row level security;
revoke all on public.school_employer_hits from anon, authenticated;

-- Campus board ------------------------------------------------------------------
create table if not exists public.school_posts (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null default auth.uid(),
  kind text not null check (kind in ('research', 'internship', 'program')),
  title text not null check (char_length(title) between 3 and 140),
  org text not null check (char_length(org) between 2 and 120),
  description text not null check (char_length(description) between 10 and 2000),
  who text check (char_length(who) <= 200),
  pay text check (char_length(pay) <= 80),
  location text check (char_length(location) <= 120),
  how_to_apply text check (char_length(how_to_apply) <= 600),
  url text check (url is null or (char_length(url) <= 2000 and url ~ '^https://')),
  contact_email text check (contact_email is null or (char_length(contact_email) <= 200 and contact_email like '%@%')),
  deadline date,
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists school_posts_school on public.school_posts (school_id, status);
alter table public.school_posts enable row level security;

create table if not exists public.school_post_interest (
  post_id uuid not null references public.school_posts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  at timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table public.school_post_interest enable row level security;
revoke all on public.school_post_interest from anon, authenticated;

-- Pilot requests from the For Schools page (written by the server only).
create table if not exists public.school_inquiries (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  name text not null check (char_length(name) <= 100),
  email text not null check (char_length(email) <= 200),
  school text not null check (char_length(school) <= 160),
  role text check (char_length(role) <= 100),
  students text check (char_length(students) <= 40),
  message text check (char_length(message) <= 2000)
);
alter table public.school_inquiries enable row level security;
revoke all on public.school_inquiries from anon, authenticated;

-- Helpers -------------------------------------------------------------------------
create or replace function public.school_is_active(s public.schools)
returns boolean
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'utc')::date between s.starts_on and s.ends_on;
$$;

-- The caller's school and role, or nothing. Used by the board's security rules.
create or replace function public.my_school_role(p_school uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.role from public.school_members m
  where m.school_id = p_school and m.user_id = auth.uid();
$$;
revoke all on function public.my_school_role(uuid) from public, anon;
grant execute on function public.my_school_role(uuid) to authenticated;

-- Board rules: members read open posts (and posters read their own); faculty
-- write their own posts; staff manage every post at their school.
grant select, insert, update, delete on public.school_posts to authenticated;
revoke all on public.school_posts from anon;
drop policy if exists "members read board" on public.school_posts;
create policy "members read board" on public.school_posts for select to authenticated
  using (
    public.my_school_role(school_id) is not null
    and (status = 'open' or author_id = (select auth.uid()) or public.my_school_role(school_id) = 'staff')
  );
drop policy if exists "faculty and staff post" on public.school_posts;
create policy "faculty and staff post" on public.school_posts for insert to authenticated
  with check (public.my_school_role(school_id) in ('faculty', 'staff') and author_id = (select auth.uid()));
drop policy if exists "authors and staff edit" on public.school_posts;
create policy "authors and staff edit" on public.school_posts for update to authenticated
  using (author_id = (select auth.uid()) and public.my_school_role(school_id) in ('faculty', 'staff') or public.my_school_role(school_id) = 'staff')
  with check (public.my_school_role(school_id) in ('faculty', 'staff'));
drop policy if exists "authors and staff delete" on public.school_posts;
create policy "authors and staff delete" on public.school_posts for delete to authenticated
  using (author_id = (select auth.uid()) and public.my_school_role(school_id) in ('faculty', 'staff') or public.my_school_role(school_id) = 'staff');

create or replace function public.school_posts_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.school_id := old.school_id; -- a post can't move to another school
  new.author_id := old.author_id;
  return new;
end;
$$;
drop trigger if exists school_posts_touch on public.school_posts;
create trigger school_posts_touch before update on public.school_posts
  for each row execute function public.school_posts_touch();

-- At most 200 open posts per school.
create or replace function public.school_posts_cap()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.school_posts where school_id = new.school_id and status = 'open') >= 200 then
    raise exception 'Limit of 200 open posts reached. Close a few first.';
  end if;
  return new;
end;
$$;
drop trigger if exists school_posts_cap on public.school_posts;
create trigger school_posts_cap before insert on public.school_posts
  for each row execute function public.school_posts_cap();

-- Joining ---------------------------------------------------------------------------
-- Called after sign-in. Joins the caller to their school (by email domain, or by
-- an email listed in school_roles) and returns what the app needs to know, or
-- null when they don't belong to an active school.
create or replace function public.join_my_school()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  em text;
  dom text;
  s public.schools;
  r text;
  m public.school_members;
  taken integer;
begin
  if uid is null then return null; end if;
  select lower(u.email) into em from auth.users u where u.id = uid;
  if em is null or position('@' in em) = 0 then return null; end if;
  dom := split_part(em, '@', 2);

  select * into m from public.school_members where user_id = uid;
  if found then
    select * into s from public.schools where id = m.school_id;
  else
    -- Faculty and staff listed by email first, then students by domain.
    select sc.* into s from public.school_roles sr join public.schools sc on sc.id = sr.school_id
      where sr.email = em and public.school_is_active(sc) limit 1;
    if not found then
      select sc.* into s from public.schools sc
        where public.school_is_active(sc)
          and exists (select 1 from unnest(sc.domains) d where dom = lower(d) or dom like '%.' || lower(d))
        order by sc.created_at limit 1;
    end if;
    if not found then return null; end if;
    r := coalesce((select sr.role from public.school_roles sr where sr.school_id = s.id and sr.email = em), 'student');
    if r = 'student' then
      perform pg_advisory_xact_lock(hashtext(s.id::text));
      select count(*) into taken from public.school_members where school_id = s.id and role = 'student';
      if taken >= s.seats then
        return jsonb_build_object('id', s.id, 'name', s.name, 'full', true);
      end if;
    end if;
    insert into public.school_members (school_id, user_id, role) values (s.id, uid, r)
      on conflict do nothing;
    select * into m from public.school_members where user_id = uid;
  end if;

  -- Keep the role in step with the staff list.
  r := coalesce((select sr.role from public.school_roles sr where sr.school_id = s.id and sr.email = em), 'student');
  if r <> m.role then
    update public.school_members set role = r where school_id = s.id and user_id = uid;
    m.role := r;
  end if;

  return jsonb_build_object(
    'id', s.id,
    'name', s.name,
    'role', m.role,
    'plan', s.plan,
    'active', public.school_is_active(s),
    'endsOn', s.ends_on,
    'studentCredits', s.student_credits
  );
end;
$$;
revoke all on function public.join_my_school() from public, anon;
grant execute on function public.join_my_school() to authenticated;

-- Credits -----------------------------------------------------------------------------
-- Spend credits for a school member: within their own monthly allowance and the
-- school's shared monthly pool.
create or replace function public.consume_school_credits(p_action text)
returns table (allowed boolean, remaining integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  price integer := public.ai_credit_cost(p_action);
  mo text := to_char(now() at time zone 'utc', 'YYYY-MM');
  s public.schools;
  used integer;
  pool_used integer;
begin
  if uid is null or price = 0 then
    return query select false, 0;
    return;
  end if;
  select sc.* into s from public.school_members m join public.schools sc on sc.id = m.school_id where m.user_id = uid;
  if not found or not public.school_is_active(s) then
    return query select false, 0;
    return;
  end if;
  insert into public.school_usage (school_id, month) values (s.id, mo) on conflict do nothing;
  select u.credits into pool_used from public.school_usage u where u.school_id = s.id and u.month = mo for update;
  insert into public.ai_usage (user_id, month, action, count) values (uid, mo, 'credits', 0)
    on conflict (user_id, month, action) do nothing;
  select u.count into used from public.ai_usage u
    where u.user_id = uid and u.month = mo and u.action = 'credits' for update;
  if used + price > s.student_credits or pool_used + price > s.pool_credits then
    return query select false, greatest(0, s.student_credits - used);
    return;
  end if;
  update public.ai_usage set count = count + price where user_id = uid and month = mo and action = 'credits';
  update public.school_usage set credits = credits + price where school_id = s.id and month = mo;
  return query select true, s.student_credits - used - price;
end;
$$;
revoke all on function public.consume_school_credits(text) from public, anon;
grant execute on function public.consume_school_credits(text) to authenticated;

create or replace function public.refund_school_credits(p_user uuid, p_action text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  price integer := public.ai_credit_cost(p_action);
  mo text := to_char(now() at time zone 'utc', 'YYYY-MM');
  sid uuid;
begin
  select school_id into sid from public.school_members where user_id = p_user;
  if sid is null then return; end if;
  update public.ai_usage set count = greatest(0, count - price)
    where user_id = p_user and month = mo and action = 'credits';
  update public.school_usage set credits = greatest(0, credits - price)
    where school_id = sid and month = mo;
end;
$$;
revoke all on function public.refund_school_credits(uuid, text) from public, anon, authenticated;
grant execute on function public.refund_school_credits(uuid, text) to service_role;

-- Activity ------------------------------------------------------------------------------
-- Record one step a student took (at most 30 of each kind a day, so the totals
-- can't be inflated). Does nothing for people who aren't in a school.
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
  if uid is null or p_kind not in ('visit', 'saved', 'scout', 'email_sent', 'reply', 'applied', 'interview', 'offer') then return; end if;
  select m.school_id into sid from public.school_members m where m.user_id = uid and m.role = 'student';
  if sid is null then return; end if;
  insert into public.school_events (school_id, user_id, day, kind) values (sid, uid, today, p_kind)
    on conflict (school_id, user_id, day, kind)
    do update set count = least(30, public.school_events.count + 1);
end;
$$;
revoke all on function public.school_track(text) from public, anon;
grant execute on function public.school_track(text) to authenticated;

-- Record a local employer a student found (Local Scout), saved or applied to.
create or replace function public.school_track_employer(p_employer text, p_city text, p_state text, p_kind text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  sid uuid;
  emp text := left(regexp_replace(trim(coalesce(p_employer, '')), '\s+', ' ', 'g'), 120);
begin
  if uid is null or char_length(emp) < 2 or p_kind not in ('found', 'saved', 'applied') then return; end if;
  select m.school_id into sid from public.school_members m where m.user_id = uid and m.role = 'student';
  if sid is null then return; end if;
  if (select count(*) from public.school_employer_hits where school_id = sid and user_id = uid
      and day = (now() at time zone 'utc')::date) >= 60 then return; end if;
  insert into public.school_employer_hits (school_id, user_id, employer, city, state, kind)
    values (sid, uid, emp, left(trim(coalesce(p_city, '')), 80), left(trim(coalesce(p_state, '')), 40), p_kind)
    on conflict do nothing;
end;
$$;
revoke all on function public.school_track_employer(text, text, text, text) from public, anon;
grant execute on function public.school_track_employer(text, text, text, text) to authenticated;

-- A student marks a campus post as interesting (it also goes on their own
-- tracker in the app). Posters see only how many students are interested.
create or replace function public.school_post_interested(p_post uuid, p_on boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  p public.school_posts;
begin
  select * into p from public.school_posts where id = p_post;
  if uid is null or not found or public.my_school_role(p.school_id) is null then return null; end if;
  if p_on then
    insert into public.school_post_interest (post_id, user_id) values (p_post, uid) on conflict do nothing;
    insert into public.school_events (school_id, user_id, day, kind)
      values (p.school_id, uid, (now() at time zone 'utc')::date, 'interested')
      on conflict (school_id, user_id, day, kind) do update set count = least(30, public.school_events.count + 1);
  else
    delete from public.school_post_interest where post_id = p_post and user_id = uid;
  end if;
  return (select count(*) from public.school_post_interest where post_id = p_post);
end;
$$;
revoke all on function public.school_post_interested(uuid, boolean) from public, anon;
grant execute on function public.school_post_interested(uuid, boolean) to authenticated;

-- How many students are interested in each post (for the poster and staff), and
-- which posts the caller marked.
create or replace function public.school_post_counts()
returns table (post_id uuid, interested integer, mine boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id,
    case when p.author_id = auth.uid() or public.my_school_role(p.school_id) = 'staff'
      then (select count(*)::integer from public.school_post_interest i where i.post_id = p.id) end,
    exists (select 1 from public.school_post_interest i where i.post_id = p.id and i.user_id = auth.uid())
  from public.school_posts p
  where public.my_school_role(p.school_id) is not null;
$$;
revoke all on function public.school_post_counts() from public, anon;
grant execute on function public.school_post_counts() to authenticated;

-- Staff ---------------------------------------------------------------------------------
-- Add or remove faculty and staff by email. Staff only; the last staff member
-- can't remove themselves.
create or replace function public.school_set_role(p_email text, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  sid uuid;
  em text := lower(trim(coalesce(p_email, '')));
begin
  select m.school_id into sid from public.school_members m where m.user_id = uid and m.role = 'staff';
  if sid is null then raise exception 'Only staff can change roles.'; end if;
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(em) > 200 then raise exception 'Enter a valid email address.'; end if;
  if p_role is null or p_role = 'student' then
    if (select role from public.school_roles where school_id = sid and email = em) = 'staff'
      and (select count(*) from public.school_roles where school_id = sid and role = 'staff') <= 1 then
      raise exception 'Add another staff member before removing the last one.';
    end if;
    delete from public.school_roles where school_id = sid and email = em;
  elsif p_role in ('faculty', 'staff') then
    if (select count(*) from public.school_roles where school_id = sid) >= 500 then
      raise exception 'Limit of 500 faculty and staff reached.';
    end if;
    insert into public.school_roles (school_id, email, role) values (sid, em, p_role)
      on conflict (school_id, email) do update set role = excluded.role;
  else
    raise exception 'Unknown role.';
  end if;
  -- Apply it now to anyone already signed in with that email.
  update public.school_members m set role = coalesce(p_role, 'student')
    from auth.users u
    where m.school_id = sid and m.user_id = u.id and lower(u.email) = em
      and coalesce(p_role, 'student') in ('student', 'faculty', 'staff');
end;
$$;
revoke all on function public.school_set_role(text, text) from public, anon;
grant execute on function public.school_set_role(text, text) to authenticated;

create or replace function public.school_people()
returns table (email text, role text, joined boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select r.email, r.role,
    exists (select 1 from public.school_members m join auth.users u on u.id = m.user_id
            where m.school_id = r.school_id and lower(u.email) = r.email)
  from public.school_roles r
  where r.school_id = (select m.school_id from public.school_members m where m.user_id = auth.uid() and m.role = 'staff')
  order by r.role desc, r.email;
$$;
revoke all on function public.school_people() from public, anon;
grant execute on function public.school_people() to authenticated;

-- The staff dashboard: anonymous totals for the last p_days days. Any group with
-- fewer than 5 students is folded into "Smaller groups", and employer counts
-- under 3 students show as null ("fewer than 3").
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
      'pool', s.pool_credits,
      'perStudent', s.student_credits),
    'board', jsonb_build_object(
      'open', (select count(*) from public.school_posts where school_id = s.id and status = 'open'),
      'interested', (select count(*) from public.school_post_interest i join public.school_posts p on p.id = i.post_id where p.school_id = s.id))
  ) into out;
  return out;
end;
$$;
revoke all on function public.school_dashboard(integer) from public, anon;
grant execute on function public.school_dashboard(integer) to authenticated;

-- Adding a school (you, in the SQL Editor) --------------------------------------------------
-- select public.create_school('Dartmouth College', array['dartmouth.edu'], 'pilot', 'career.office@dartmouth.edu', '2027-06-30');
-- Plans: pilot (free, 100 students), department (100 students), campus (pass p_seats).
-- Each student gets up to 300 credits a month from the school's shared pool:
-- 60 credits a student for pilots, 80 for departments, 40 for campus plans.
create or replace function public.create_school(
  p_name text, p_domains text[], p_plan text, p_staff_email text, p_ends_on date, p_seats integer default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  seats integer := coalesce(p_seats, case p_plan when 'campus' then 500 else 100 end);
  per integer := case p_plan when 'pilot' then 60 when 'department' then 80 else 40 end;
  sid uuid;
begin
  if p_plan not in ('pilot', 'department', 'campus') then raise exception 'Plan must be pilot, department or campus.'; end if;
  insert into public.schools (name, domains, plan, seats, pool_credits, ends_on)
    values (p_name, (select array_agg(lower(trim(d))) from unnest(p_domains) d), p_plan, seats, seats * per, p_ends_on)
    returning id into sid;
  insert into public.school_roles (school_id, email, role) values (sid, lower(trim(p_staff_email)), 'staff');
  return sid;
end;
$$;
revoke all on function public.create_school(text, text[], text, text, date, integer) from public, anon, authenticated;
grant execute on function public.create_school(text, text[], text, text, date, integer) to service_role;
