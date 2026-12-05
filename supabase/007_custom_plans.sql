-- Internium for Schools: custom plans and extra AI credit bundles.
-- Run after 006_schools.sql (SQL Editor → New query → paste → Run). Safe to re-run.

-- Custom plans sit alongside pilot, department and campus.
alter table public.schools drop constraint if exists schools_plan_check;
alter table public.schools add constraint schools_plan_check check (plan in ('pilot', 'department', 'campus', 'custom'));

-- Extra credits bought on top of the plan's pool (10,000 or 50,000 a month per bundle).
alter table public.schools add column if not exists extra_credits integer not null default 0 check (extra_credits >= 0);

-- The pool each month is the plan's pool plus any bundles.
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
  if used + price > s.student_credits or pool_used + price > s.pool_credits + s.extra_credits then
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

-- Adding a custom school (you, in the SQL Editor), with the seats and monthly pool
-- from the quote on /schools:
-- select public.create_custom_school('State University', array['state.edu'], 'career@state.edu', '2027-08-31', 1200, 48500);
create or replace function public.create_custom_school(
  p_name text, p_domains text[], p_staff_email text, p_ends_on date, p_seats integer, p_pool integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  sid uuid;
begin
  if p_seats is null or p_seats < 1 then raise exception 'Seats must be at least 1.'; end if;
  if p_pool is null or p_pool < 0 then raise exception 'The monthly pool can’t be negative.'; end if;
  insert into public.schools (name, domains, plan, seats, pool_credits, ends_on)
    values (p_name, (select array_agg(lower(trim(d))) from unnest(p_domains) d), 'custom', p_seats, p_pool, p_ends_on)
    returning id into sid;
  insert into public.school_roles (school_id, email, role) values (sid, lower(trim(p_staff_email)), 'staff');
  return sid;
end;
$$;
revoke all on function public.create_custom_school(text, text[], text, date, integer, integer) from public, anon, authenticated;
grant execute on function public.create_custom_school(text, text[], text, date, integer, integer) to service_role;

-- Selling a credit bundle to any school (you, in the SQL Editor):
-- select public.add_school_credits('State University', 10000);  -- one 10,000-credit bundle
-- select public.add_school_credits('State University', 50000);  -- one 50,000-credit bundle
-- Pass a negative number to take a bundle away when it ends.
create or replace function public.add_school_credits(p_school_name text, p_monthly_credits integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  total integer;
  n integer;
begin
  select count(*) into n from public.schools where name = p_school_name;
  if n = 0 then raise exception 'No school named %.', p_school_name; end if;
  if n > 1 then raise exception 'More than one school is named %; update it by id instead.', p_school_name; end if;
  update public.schools set extra_credits = greatest(0, extra_credits + p_monthly_credits)
    where name = p_school_name returning extra_credits into total;
  return total;
end;
$$;
revoke all on function public.add_school_credits(text, integer) from public, anon, authenticated;
grant execute on function public.add_school_credits(text, integer) to service_role;

-- The dashboard shows the pool including bundles (same as 006, plus extra credits).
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
    'board', jsonb_build_object(
      'open', (select count(*) from public.school_posts where school_id = s.id and status = 'open'),
      'interested', (select count(*) from public.school_post_interest i join public.school_posts p on p.id = i.post_id where p.school_id = s.id))
  ) into out;
  return out;
end;
$$;
revoke all on function public.school_dashboard(integer) from public, anon;
grant execute on function public.school_dashboard(integer) to authenticated;
