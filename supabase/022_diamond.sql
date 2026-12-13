-- Internium: the Diamond plan, and Local Scout's lower credit price.
-- Run after 020_admin_dashboard.sql: Supabase → SQL Editor → New query → paste → Run. Safe to re-run.
-- This file includes everything in 021_scout_price.sql, so 021 doesn't need to be run on its own.
--
-- 1. Local Scout costs 36 credits (was 90) and each extra city 18 (was 45), matching lib/pro.mjs.
-- 2. Diamond ($50 a month) has 2,500 credits a month; Pro keeps 1,000. The plan comes from the
--    student's active subscription row, which only the server writes.
-- 3. internium_plans() tells the server this file has been run. Until it answers, the site doesn't
--    sell Diamond, so nobody can pay for Diamond and get Pro's credits.

create or replace function public.ai_credit_cost(p_action text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_action
    when 'scout' then 36
    when 'scout_city' then 18
    when 'form' then 30
    when 'application' then 25
    when 'connect' then 25
    when 'review' then 20
    when 'briefing' then 15
    when 'email' then 10
    when 'speech' then 6
    when 'interview' then 5
    when 'letter' then 5
    when 'chat' then 2
    when 'import' then 1
    when 'voice' then 1
    else 0 end;
$$;

create or replace function public.consume_ai_credits(p_action text)
returns table (allowed boolean, remaining integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  cap integer;
  price integer := public.ai_credit_cost(p_action);
  m text := to_char(now() at time zone 'utc', 'YYYY-MM');
  used integer;
begin
  if uid is null or price = 0 then
    return query select false, 0;
    return;
  end if;
  -- The largest allowance among the student's active subscriptions: 2,500 for Diamond, 1,000 for Pro.
  select max(case when s.plan = 'diamond' then 2500 else 1000 end) into cap
    from public.subscriptions s
    where s.user_id = uid
      and s.status in ('active', 'trialing', 'past_due')
      and (s.current_period_end is null or s.current_period_end > now());
  if cap is null then
    return query select false, 0;
    return;
  end if;
  insert into public.ai_usage (user_id, month, action, count)
    values (uid, m, 'credits', 0)
    on conflict (user_id, month, action) do nothing;
  select u.count into used from public.ai_usage u
    where u.user_id = uid and u.month = m and u.action = 'credits'
    for update;
  if used + price > cap then
    return query select false, greatest(0, cap - used);
    return;
  end if;
  update public.ai_usage set count = count + price
    where user_id = uid and month = m and action = 'credits';
  return query select true, cap - used - price;
end;
$$;
revoke all on function public.consume_ai_credits(text) from public, anon;
grant execute on function public.consume_ai_credits(text) to authenticated;

-- The plans this database knows how to give credits for.
create or replace function public.internium_plans()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['pro', 'diamond'];
$$;
grant execute on function public.internium_plans() to anon, authenticated;
