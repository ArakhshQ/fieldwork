-- Internium: Local Scout limits (free: 4 a month; Pro: a weekly budget of what the searches really
-- cost) and the real cost of each AI tool.
-- Run after 016_saved_work.sql: Supabase → SQL Editor → New query → paste → Run. Safe to re-run.
--
-- The limits themselves (4, the $2 a week for each Pro student and the $3 a day for all free
-- searches) are settings on the server.
-- Only the server (secret key) can call these functions or read these tables.

-- One row per student and period: 'free:2026-12' (a month) or 'pro:2026-12-07' (the week from that
-- Monday). Free amounts are in half searches (`used`, `tries`); Pro amounts are in dollars (`usd`,
-- `spent`). `tries` and `spent` also count searches that found nothing and were given back, so
-- they can't be repeated without end.
create table if not exists public.scout_uses (
  user_id uuid not null references auth.users (id) on delete cascade,
  period text not null check (char_length(period) <= 20),
  used integer not null default 0,
  tries integer not null default 0,
  usd numeric(10, 4) not null default 0,
  spent numeric(10, 4) not null default 0,
  primary key (user_id, period)
);
alter table public.scout_uses add column if not exists usd numeric(10, 4) not null default 0;
alter table public.scout_uses add column if not exists spent numeric(10, 4) not null default 0;
alter table public.scout_uses enable row level security;
revoke all on public.scout_uses from anon, authenticated;

create or replace function public.claim_scout(p_user uuid, p_period text, p_amount integer, p_cap integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.scout_uses;
begin
  insert into public.scout_uses (user_id, period) values (p_user, p_period) on conflict do nothing;
  select * into r from public.scout_uses where user_id = p_user and period = p_period for update;
  if r.used + p_amount > p_cap or r.tries + p_amount > p_cap * 2 then
    return jsonb_build_object('ok', false, 'left', greatest(0, least(p_cap - r.used, p_cap * 2 - r.tries)));
  end if;
  update public.scout_uses set used = used + p_amount, tries = tries + p_amount
    where user_id = p_user and period = p_period;
  return jsonb_build_object('ok', true, 'left', p_cap - r.used - p_amount);
end;
$$;

-- Give a search back: it found nothing or failed (p_ran), or it never started (not p_ran).
create or replace function public.release_scout(p_user uuid, p_period text, p_amount integer, p_ran boolean)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.scout_uses
    set used = greatest(0, used - p_amount),
        tries = case when p_ran then tries else greatest(0, tries - p_amount) end
    where user_id = p_user and period = p_period;
$$;

-- Pro: how much of the week is used (0 to 1). What last week went over its budget comes off this week.
create or replace function public.pro_scout_used(p_user uuid, p_period text, p_prev text, p_budget numeric)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select least(1, round((
    coalesce((select usd from public.scout_uses where user_id = p_user and period = p_period), 0)
    + greatest(0, coalesce((select usd from public.scout_uses where user_id = p_user and period = p_prev), 0) - p_budget)
  ) / p_budget, 2));
$$;

-- Pro: set p_reserve dollars aside for one search, if any of the week is left.
create or replace function public.claim_scout_usd(p_user uuid, p_period text, p_prev text, p_budget numeric, p_reserve numeric)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.scout_uses;
  used numeric;
begin
  insert into public.scout_uses (user_id, period) values (p_user, p_period) on conflict do nothing;
  select * into r from public.scout_uses where user_id = p_user and period = p_period for update;
  used := public.pro_scout_used(p_user, p_period, p_prev, p_budget);
  if used >= 1 or r.spent >= p_budget * 2 then
    return jsonb_build_object('ok', false, 'used', used);
  end if;
  update public.scout_uses set usd = usd + p_reserve, spent = spent + p_reserve
    where user_id = p_user and period = p_period;
  return jsonb_build_object('ok', true, 'used', used);
end;
$$;

-- Pro: swap money set aside for the real cost, or give a search back.
create or replace function public.adjust_scout_usd(p_user uuid, p_period text, p_usd numeric, p_spent numeric)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.scout_uses
    set usd = greatest(0, usd + p_usd), spent = greatest(0, spent + p_spent)
    where user_id = p_user and period = p_period;
$$;

create or replace function public.pro_scout_status(p_user uuid, p_period text, p_prev text, p_budget numeric)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('used', public.pro_scout_used(p_user, p_period, p_prev, p_budget));
$$;

-- The shared money for free searches. It adds up day by day (p_daily dollars a day, with a four-day
-- head start), so what quiet days don't use is there on a busy day. A month never costs more than
-- before: p_daily times the days in the month. One day can use at most five days' worth.
create or replace function public.free_pool_room(p_daily numeric, p_reserve numeric)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with t as (select (now() at time zone 'utc')::date as today),
  m as (
    select today, date_trunc('month', today)::date as first,
      extract(day from today)::integer as n,
      extract(day from date_trunc('month', today) + interval '1 month' - interval '1 day')::integer as days
    from t)
  select coalesce((select sum(d.usd) from public.free_scout_days d where d.day >= m.first and d.day <= m.today), 0) + p_reserve <= p_daily * least(m.days, m.n + 4)
     and coalesce((select d.usd from public.free_scout_days d where d.day = m.today), 0) + p_reserve <= p_daily * 5
  from m;
$$;

-- Set aside p_reserve dollars for one free search. Returns the day to settle it on, or null when
-- there's no room.
create or replace function public.claim_free_pool(p_daily numeric, p_reserve numeric)
returns date
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'utc')::date;
begin
  insert into public.free_scout_days (day) values (today) on conflict (day) do nothing;
  perform 1 from public.free_scout_days where day = today for update;
  if not public.free_pool_room(p_daily, p_reserve) then
    return null;
  end if;
  update public.free_scout_days set runs = runs + 1, usd = usd + p_reserve where day = today;
  return today;
end;
$$;

-- Replace the money set aside with what the search really cost.
create or replace function public.settle_free_pool(p_day date, p_reserve numeric, p_cost numeric)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.free_scout_days set usd = greatest(0, usd - p_reserve + greatest(0, coalesce(p_cost, 0))) where day = p_day;
$$;

-- What a student has used, and whether free searches are open right now.
create or replace function public.scout_status(p_user uuid, p_period text, p_daily numeric, p_reserve numeric)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'used', coalesce((select used from public.scout_uses where user_id = p_user and period = p_period), 0),
    'tries', coalesce((select tries from public.scout_uses where user_id = p_user and period = p_period), 0),
    'open', public.free_pool_room(p_daily, p_reserve));
$$;

-- What each student's AI use really cost, per tool and day, for the owner's admin page.
create table if not exists public.ai_costs (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null default (now() at time zone 'utc')::date,
  tool text not null check (char_length(tool) between 1 and 40),
  uses integer not null default 0,
  usd numeric(12, 5) not null default 0,
  highest numeric(12, 5) not null default 0,
  primary key (user_id, day, tool)
);
create index if not exists ai_costs_day on public.ai_costs (day);
alter table public.ai_costs enable row level security;
revoke all on public.ai_costs from anon, authenticated;

create or replace function public.log_ai_cost(p_user uuid, p_tool text, p_usd numeric)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.ai_costs (user_id, tool, uses, usd, highest)
    values (p_user, p_tool, 1, greatest(0, p_usd), greatest(0, p_usd))
    on conflict (user_id, day, tool) do update
      set uses = public.ai_costs.uses + 1,
          usd = public.ai_costs.usd + excluded.usd,
          highest = greatest(public.ai_costs.highest, excluded.highest);
$$;

-- Totals per tool for the last p_days days.
create or replace function public.admin_ai_costs(p_days integer default 30)
returns table (tool text, students bigint, uses bigint, usd numeric, highest numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select c.tool, count(distinct c.user_id), sum(c.uses), sum(c.usd), max(c.highest)
    from public.ai_costs c
    where c.day > (now() at time zone 'utc')::date - p_days
    group by c.tool order by sum(c.usd) desc;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'claim_scout(uuid, text, integer, integer)', 'release_scout(uuid, text, integer, boolean)',
    'pro_scout_used(uuid, text, text, numeric)', 'claim_scout_usd(uuid, text, text, numeric, numeric)',
    'adjust_scout_usd(uuid, text, numeric, numeric)', 'pro_scout_status(uuid, text, text, numeric)',
    'free_pool_room(numeric, numeric)', 'claim_free_pool(numeric, numeric)', 'settle_free_pool(date, numeric, numeric)',
    'scout_status(uuid, text, numeric, numeric)', 'log_ai_cost(uuid, text, numeric)', 'admin_ai_costs(integer)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
end $$;
