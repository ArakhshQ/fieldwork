-- Internium: the open pilot (offered to every visitor while it has room) and the pilot's daily use.
-- Run after 018_pilot.sql: Supabase → SQL Editor → New query → paste → Run. Safe to re-run.
--
-- One pilot at a time can be "on the site". Visitors then see a pop-up and a Pilot card on the Plans page,
-- and can join it without an invite link. Invite links keep working for every pilot.

alter table public.student_pilots add column if not exists open boolean not null default false;
create unique index if not exists student_pilots_one_open on public.student_pilots ((true)) where open;

-- The pilot on the site, if it still takes students: { left, seats, credits, bonus, days }, or { left: 0 }.
create or replace function public.pilot_open()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select jsonb_build_object(
      'left', greatest(0, p.seats - (select count(*) from public.pilot_members m where m.pilot_id = p.id)),
      'seats', p.seats, 'credits', p.credits, 'bonus', p.bonus, 'days', p.days)
    from public.student_pilots p where p.open and p.joining limit 1), jsonb_build_object('left', 0));
$$;

-- Join the pilot on the site. Same answers as join_pilot.
create or replace function public.join_open_pilot(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c text;
begin
  select code into c from public.student_pilots where open limit 1;
  if c is null then
    return jsonb_build_object('ok', false, 'reason', 'closed');
  end if;
  return public.join_pilot(p_user, c);
end;
$$;

-- For the admin page: what pilot students did each day (only uses after they joined).
-- [{ day, students, uses, usd, tools: { tool: uses } }], oldest first.
create or replace function public.admin_pilot_daily(p_days integer default 30)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with used as (
    select c.day, c.user_id, c.tool, c.uses, c.usd
      from public.ai_costs c
      join public.pilot_members m on m.user_id = c.user_id
      where c.day > (now() at time zone 'utc')::date - least(greatest(p_days, 1), 365)
        and c.day >= (m.joined_at at time zone 'utc')::date
  ),
  tools as (
    select day, jsonb_object_agg(tool, n) as tools
      from (select day, tool, sum(uses) as n from used group by day, tool) t
      group by day
  )
  select coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'students', d.students, 'uses', d.uses, 'usd', round(d.usd, 4), 'tools', t.tools) order by d.day), '[]'::jsonb)
    from (select day, count(distinct user_id) as students, sum(uses) as uses, sum(usd) as usd from used group by day) d
    join tools t on t.day = d.day;
$$;

do $$
declare f text;
begin
  foreach f in array array['pilot_open()', 'join_open_pilot(uuid)', 'admin_pilot_daily(integer)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
end $$;
