-- Internium: the student pilot (free Pro for invited students, in return for feedback).
-- Run after 017_scout_limits.sql: Supabase → SQL Editor → New query → paste → Run. Safe to re-run.
--
-- The owner makes a pilot on the admin page and shares its link. Each student who joins gets their own
-- credits, once (they don't refill), and more when they send the feedback form.
-- Students can read only their own membership. Everything else goes through the server (secret key),
-- except spending credits, which checks the signed-in student like the other plans do.

create table if not exists public.student_pilots (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  code text not null unique default public.new_join_code(),
  seats integer not null check (seats between 1 and 1000),
  credits integer not null check (credits between 0 and 5000),
  bonus integer not null check (bonus between 0 and 5000),
  days integer not null check (days between 1 and 365),
  emails boolean not null default false, -- send the one feedback email
  joining boolean not null default true, -- the link still works
  created_at timestamptz not null default now()
);

create table if not exists public.pilot_members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  pilot_id uuid not null references public.student_pilots (id) on delete cascade,
  joined_at timestamptz not null default now(),
  ends_at timestamptz not null,
  used integer not null default 0,
  allowance integer not null,
  bonus integer not null default 0,
  features text[] not null default '{}', -- which AI tools they have used
  rated text[] not null default '{}', -- tools they answered "Was this useful?" for
  asked_at timestamptz, -- when Internium started asking for feedback
  emailed_at timestamptz,
  feedback_at timestamptz
);

create table if not exists public.pilot_feedback (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  pilot_id uuid not null references public.student_pilots (id) on delete cascade,
  kind text not null check (kind in ('quick', 'full')),
  answers jsonb not null check (pg_column_size(answers) <= 12000),
  created_at timestamptz not null default now()
);

alter table public.student_pilots enable row level security;
alter table public.pilot_members enable row level security;
alter table public.pilot_feedback enable row level security;
revoke all on public.student_pilots, public.pilot_members, public.pilot_feedback from anon, authenticated;
grant select on public.pilot_members to authenticated;
drop policy if exists "own pilot" on public.pilot_members;
create policy "own pilot" on public.pilot_members for select to authenticated using (user_id = (select auth.uid()));
grant select, insert, update on public.student_pilots to service_role;
grant execute on function public.new_join_code() to service_role;

-- Join with the code from the link. Returns { ok } or { ok: false, reason }.
create or replace function public.join_pilot(p_user uuid, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.student_pilots;
begin
  if exists (select 1 from public.pilot_members where user_id = p_user) then
    return jsonb_build_object('ok', false, 'reason', 'already');
  end if;
  select * into p from public.student_pilots where public.clean_code(code) = public.clean_code(p_code) for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'code');
  end if;
  if not p.joining then
    return jsonb_build_object('ok', false, 'reason', 'closed');
  end if;
  if (select count(*) from public.pilot_members where pilot_id = p.id) >= p.seats then
    return jsonb_build_object('ok', false, 'reason', 'full');
  end if;
  insert into public.pilot_members (user_id, pilot_id, ends_at, allowance, bonus)
    values (p_user, p.id, now() + make_interval(days => p.days), p.credits, p.bonus)
    on conflict (user_id) do nothing;
  return jsonb_build_object('ok', true);
end;
$$;

-- Spend pilot credits for one use of an AI tool by the calling student.
create or replace function public.consume_pilot_credits(p_action text)
returns table (allowed boolean, remaining integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  price integer := public.ai_credit_cost(p_action);
  m public.pilot_members;
begin
  select * into m from public.pilot_members where user_id = uid for update;
  if not found or price = 0 or m.ends_at <= now() then
    return query select false, 0;
    return;
  end if;
  if m.used + price > m.allowance then
    return query select false, m.allowance - m.used;
    return;
  end if;
  update public.pilot_members set used = used + price where user_id = uid;
  return query select true, m.allowance - m.used - price;
end;
$$;
revoke all on function public.consume_pilot_credits(text) from public, anon;
grant execute on function public.consume_pilot_credits(text) to authenticated;

create or replace function public.refund_pilot_credits(p_user uuid, p_action text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.pilot_members set used = greatest(0, used - public.ai_credit_cost(p_action)) where user_id = p_user;
$$;

-- Note which tool a student used. After more than three different tools, or half their credits, it's
-- time to ask for feedback. Returns { email: true } once, when the feedback email should go out.
create or replace function public.pilot_used(p_user uuid, p_feature text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.pilot_members;
  send boolean;
begin
  update public.pilot_members
    set features = case when p_feature = any (features) then features else array_append(features, left(p_feature, 40)) end
    where user_id = p_user
    returning * into m;
  if not found or m.feedback_at is not null then
    return jsonb_build_object('email', false);
  end if;
  if m.asked_at is null then
    if cardinality(m.features) <= 3 and m.used * 2 < m.allowance then
      return jsonb_build_object('email', false);
    end if;
    update public.pilot_members set asked_at = now() where user_id = p_user;
  end if;
  send := m.emailed_at is null and (select p.emails from public.student_pilots p where p.id = m.pilot_id);
  if send then
    update public.pilot_members set emailed_at = now() where user_id = p_user;
  end if;
  return jsonb_build_object('email', send, 'bonus', m.bonus, 'total', m.allowance + m.bonus);
end;
$$;

-- The email couldn't be sent: try again after their next use.
create or replace function public.pilot_email_failed(p_user uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.pilot_members set emailed_at = null where user_id = p_user;
$$;

-- "Was this useful?" after a result, once per tool.
create or replace function public.pilot_quick(p_user uuid, p_tool text, p_answers jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  pid uuid;
begin
  update public.pilot_members set rated = array_append(rated, p_tool)
    where user_id = p_user and not (p_tool = any (rated))
    returning pilot_id into pid;
  if pid is null then
    return false;
  end if;
  insert into public.pilot_feedback (user_id, pilot_id, kind, answers)
    values (p_user, pid, 'quick', p_answers || jsonb_build_object('tool', p_tool));
  return true;
end;
$$;

-- The feedback form. The first time, it adds the bonus credits. Returns { ok, added }.
create or replace function public.submit_pilot_feedback(p_user uuid, p_answers jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m public.pilot_members;
begin
  select * into m from public.pilot_members where user_id = p_user for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_member');
  end if;
  if m.feedback_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'already');
  end if;
  insert into public.pilot_feedback (user_id, pilot_id, kind, answers) values (p_user, m.pilot_id, 'full', p_answers);
  update public.pilot_members set feedback_at = now(), allowance = allowance + bonus where user_id = p_user;
  return jsonb_build_object('ok', true, 'added', case when m.ends_at > now() then m.bonus else 0 end);
end;
$$;

-- Everything for the admin page: pilots, students with what their AI use cost, and their answers.
create or replace function public.admin_pilots()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'pilots', coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc) from public.student_pilots p), '[]'::jsonb),
    'members', coalesce((
      select jsonb_agg(to_jsonb(m) || jsonb_build_object(
        'email', u.email,
        'usd', coalesce((select sum(c.usd) from public.ai_costs c where c.user_id = m.user_id and c.day >= (m.joined_at at time zone 'utc')::date), 0)
      ) order by m.joined_at)
      from public.pilot_members m join auth.users u on u.id = m.user_id), '[]'::jsonb),
    'feedback', coalesce((
      select jsonb_agg(to_jsonb(f) || jsonb_build_object('email', u.email) order by f.created_at desc)
      from public.pilot_feedback f join auth.users u on u.id = f.user_id), '[]'::jsonb));
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'join_pilot(uuid, text)', 'refund_pilot_credits(uuid, text)', 'pilot_used(uuid, text)', 'pilot_email_failed(uuid)',
    'pilot_quick(uuid, text, jsonb)', 'submit_pilot_feedback(uuid, jsonb)', 'admin_pilots()'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
end $$;
