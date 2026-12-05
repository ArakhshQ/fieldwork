-- Internium for Schools: school access codes, contracts and the owner's admin page.
-- Run after 007_custom_plans.sql (SQL Editor → New query → paste → Run). Safe to re-run.
--
-- - Every school gets an access code. Students join only when they sign in with
--   the school's email domain AND enter the code (faculty and staff added by
--   email don't need it). Staff can see and change the code in Campus office.
-- - Contracts are drafted on /admin, accepted by the school online, then turned
--   into an active school with one click. Only the server (secret key) can read
--   or change contracts; the admin page talks to the server, never to these tables.

-- Access codes -----------------------------------------------------------------
alter table public.schools add column if not exists join_code text;

-- A new code like 7F3A-90C2: 8 random characters, easy to read out loud.
create or replace function public.new_join_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select regexp_replace(upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), '^(.{4})(.{4})$', '\1-\2');
$$;
revoke all on function public.new_join_code() from public, anon, authenticated;

update public.schools set join_code = public.new_join_code() where join_code is null;
alter table public.schools alter column join_code set default public.new_join_code();
alter table public.schools alter column join_code set not null;

create or replace function public.clean_code(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g'));
$$;

-- Wrong-code attempts, so codes can't be guessed: 10 a day per student.
create table if not exists public.school_join_attempts (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  count integer not null default 0,
  primary key (user_id, day)
);
alter table public.school_join_attempts enable row level security;
revoke all on public.school_join_attempts from anon, authenticated;

-- Joining now needs the code for students. Returns:
--   { id, name, role, plan, active, endsOn, studentCredits }  when they're in
--   { id, name, needsCode: true [, wrongCode: true] [, locked: true] }  when their
--     email matches a school but they haven't entered the right code yet
--   { id, name, full: true }  when the school has no seats left
--   null  when no school matches
drop function if exists public.join_my_school();
create or replace function public.join_my_school(p_code text default null)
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
  tries integer;
  today date := (now() at time zone 'utc')::date;
begin
  if uid is null then return null; end if;
  select lower(u.email) into em from auth.users u where u.id = uid;
  if em is null or position('@' in em) = 0 then return null; end if;
  dom := split_part(em, '@', 2);

  select * into m from public.school_members where user_id = uid;
  if found then
    select * into s from public.schools where id = m.school_id;
  else
    -- Faculty and staff listed by email join without a code.
    select sc.* into s from public.school_roles sr join public.schools sc on sc.id = sr.school_id
      where sr.email = em and public.school_is_active(sc) limit 1;
    if found then
      r := (select sr.role from public.school_roles sr where sr.school_id = s.id and sr.email = em);
      insert into public.school_members (school_id, user_id, role) values (s.id, uid, r) on conflict do nothing;
    else
      select sc.* into s from public.schools sc
        where public.school_is_active(sc)
          and exists (select 1 from unnest(sc.domains) d where dom = lower(d) or dom like '%.' || lower(d))
        order by sc.created_at limit 1;
      if not found then return null; end if;
      if p_code is null or public.clean_code(p_code) = '' then
        return jsonb_build_object('id', s.id, 'name', s.name, 'needsCode', true);
      end if;
      select coalesce((select a.count from public.school_join_attempts a where a.user_id = uid and a.day = today), 0) into tries;
      if tries >= 10 then
        return jsonb_build_object('id', s.id, 'name', s.name, 'needsCode', true, 'locked', true);
      end if;
      if public.clean_code(p_code) <> public.clean_code(s.join_code) then
        insert into public.school_join_attempts (user_id, day, count) values (uid, today, 1)
          on conflict (user_id, day) do update set count = public.school_join_attempts.count + 1;
        return jsonb_build_object('id', s.id, 'name', s.name, 'needsCode', true, 'wrongCode', true, 'locked', tries + 1 >= 10);
      end if;
      perform pg_advisory_xact_lock(hashtext(s.id::text));
      select count(*) into taken from public.school_members where school_id = s.id and role = 'student';
      if taken >= s.seats then
        return jsonb_build_object('id', s.id, 'name', s.name, 'full', true);
      end if;
      insert into public.school_members (school_id, user_id, role) values (s.id, uid, 'student') on conflict do nothing;
    end if;
    select * into m from public.school_members where user_id = uid;
  end if;

  -- Keep the role in step with the faculty and staff list.
  r := coalesce((select sr.role from public.school_roles sr where sr.school_id = s.id and sr.email = em), 'student');
  if r <> m.role then
    update public.school_members set role = r where school_id = s.id and user_id = uid;
    m.role := r;
  end if;

  return jsonb_build_object(
    'id', s.id, 'name', s.name, 'role', m.role, 'plan', s.plan,
    'active', public.school_is_active(s), 'endsOn', s.ends_on, 'studentCredits', s.student_credits
  );
end;
$$;
revoke all on function public.join_my_school(text) from public, anon;
grant execute on function public.join_my_school(text) to authenticated;

-- Staff see their school's code, and can change it (for example if it was shared
-- too widely). Changing it doesn't remove anyone who already joined.
create or replace function public.school_join_code(p_rotate boolean default false)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  sid uuid;
  code text;
begin
  select m.school_id into sid from public.school_members m where m.user_id = auth.uid() and m.role = 'staff';
  if sid is null then raise exception 'Only staff can see the access code.'; end if;
  if p_rotate then
    update public.schools set join_code = public.new_join_code() where id = sid returning join_code into code;
  else
    select join_code into code from public.schools where id = sid;
  end if;
  return code;
end;
$$;
revoke all on function public.school_join_code(boolean) from public, anon;
grant execute on function public.school_join_code(boolean) to authenticated;

-- Requests and contracts ----------------------------------------------------------
alter table public.school_inquiries add column if not exists status text not null default 'new';
alter table public.school_inquiries drop constraint if exists school_inquiries_status_check;
alter table public.school_inquiries add constraint school_inquiries_status_check check (status in ('new', 'talking', 'contract', 'won', 'closed'));
alter table public.school_inquiries add column if not exists notes text check (char_length(notes) <= 4000);

create table if not exists public.school_contracts (
  id uuid primary key default gen_random_uuid(),
  inquiry_id bigint references public.school_inquiries (id) on delete set null,
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  status text not null default 'draft' check (status in ('draft', 'sent', 'signed', 'active', 'cancelled')),
  provider text not null check (char_length(provider) between 2 and 200),
  governing_law text not null default '' check (char_length(governing_law) <= 80),
  school_name text not null check (char_length(school_name) between 2 and 160),
  domains text[] not null default '{}',
  contact_name text not null default '' check (char_length(contact_name) <= 100),
  contact_email text not null default '' check (char_length(contact_email) <= 200),
  staff_email text not null default '' check (char_length(staff_email) <= 200),
  plan text not null check (plan in ('pilot', 'department', 'campus', 'custom')),
  seats integer not null check (seats between 1 and 200000),
  pool_credits integer not null check (pool_credits >= 0),
  extra_credits integer not null default 0 check (extra_credits >= 0),
  small_bundles integer not null default 0,
  large_bundles integer not null default 0,
  launch_support boolean not null default false,
  years integer not null default 1 check (years in (1, 2)),
  price_per_year integer not null check (price_per_year >= 0),
  starts_on date not null,
  ends_on date not null,
  payment_terms text not null default 'Net 30 from invoice' check (char_length(payment_terms) <= 200),
  notes text check (char_length(notes) <= 4000),
  sent_at timestamptz,
  accepted_name text,
  accepted_title text,
  accepted_email text,
  accepted_at timestamptz,
  accepted_ip text,
  school_id uuid references public.schools (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on > starts_on)
);
alter table public.school_contracts enable row level security;
revoke all on public.school_contracts from anon, authenticated;

-- Turn a signed contract into an active school, with its access code and first
-- staff member. Returns { schoolId, code }.
create or replace function public.admin_activate_contract(p_contract uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.school_contracts;
  sid uuid;
  code text := public.new_join_code();
begin
  select * into c from public.school_contracts where id = p_contract for update;
  if not found then raise exception 'Contract not found.'; end if;
  if c.status <> 'signed' then raise exception 'Only a signed contract can be activated (this one is %).', c.status; end if;
  if cardinality(c.domains) = 0 then raise exception 'Add the school’s email domain first.'; end if;
  if c.staff_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Add the staff email for the school’s first admin first.'; end if;
  insert into public.schools (name, domains, plan, seats, pool_credits, extra_credits, starts_on, ends_on, join_code)
    values (c.school_name, (select array_agg(lower(trim(d))) from unnest(c.domains) d), c.plan, c.seats,
            c.pool_credits, c.extra_credits, c.starts_on, c.ends_on, code)
    returning id into sid;
  insert into public.school_roles (school_id, email, role) values (sid, lower(trim(c.staff_email)), 'staff')
    on conflict (school_id, email) do update set role = 'staff';
  update public.school_contracts set status = 'active', school_id = sid, updated_at = now() where id = c.id;
  if c.inquiry_id is not null then
    update public.school_inquiries set status = 'won' where id = c.inquiry_id;
  end if;
  return jsonb_build_object('schoolId', sid, 'code', code);
end;
$$;

-- Every school with its numbers, for the admin page.
create or replace function public.admin_schools()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x order by x.created_at desc), '[]'::jsonb) from (
    select s.id, s.name, s.domains, s.plan, s.seats, s.student_credits as "studentCredits",
      s.pool_credits as pool, s.extra_credits as extra, s.starts_on as "startsOn", s.ends_on as "endsOn",
      public.school_is_active(s) as active, s.join_code as code, s.created_at,
      (select count(*) from public.school_members m where m.school_id = s.id and m.role = 'student') as students,
      (select count(*) from public.school_members m where m.school_id = s.id and m.role = 'faculty') as faculty,
      (select count(*) from public.school_members m where m.school_id = s.id and m.role = 'staff') as staff,
      coalesce((select u.credits from public.school_usage u where u.school_id = s.id
        and u.month = to_char(now() at time zone 'utc', 'YYYY-MM')), 0) as used,
      coalesce((select array_agg(r.email order by r.email) from public.school_roles r where r.school_id = s.id and r.role = 'staff'), '{}') as "staffEmails"
    from public.schools s
  ) x;
$$;

-- Change a school from the admin page. Every key in p_patch is optional:
-- { endsOn, seats, pool, addCredits, domains, rotateCode, staffEmail }
create or replace function public.admin_update_school(p_school uuid, p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.schools;
begin
  select * into s from public.schools where id = p_school for update;
  if not found then raise exception 'School not found.'; end if;
  update public.schools set
    ends_on = coalesce((p_patch->>'endsOn')::date, ends_on),
    seats = coalesce((p_patch->>'seats')::integer, seats),
    pool_credits = coalesce((p_patch->>'pool')::integer, pool_credits),
    extra_credits = greatest(0, extra_credits + coalesce((p_patch->>'addCredits')::integer, 0)),
    domains = coalesce((select array_agg(lower(trim(d))) from jsonb_array_elements_text(p_patch->'domains') d where trim(d) <> ''), domains),
    join_code = case when (p_patch->>'rotateCode')::boolean then public.new_join_code() else join_code end
  where id = p_school;
  if coalesce(p_patch->>'staffEmail', '') ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    insert into public.school_roles (school_id, email, role) values (p_school, lower(trim(p_patch->>'staffEmail')), 'staff')
      on conflict (school_id, email) do update set role = 'staff';
  end if;
  return (select x from jsonb_array_elements(public.admin_schools()) x where x->>'id' = p_school::text);
end;
$$;

revoke all on function public.admin_activate_contract(uuid) from public, anon, authenticated;
revoke all on function public.admin_schools() from public, anon, authenticated;
revoke all on function public.admin_update_school(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.admin_activate_contract(uuid) to service_role;
grant execute on function public.admin_schools() to service_role;
grant execute on function public.admin_update_school(uuid, jsonb) to service_role;
grant all on public.school_contracts, public.school_inquiries to service_role;
