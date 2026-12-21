-- Internium: the free trial. A student who chooses it gets Pro through Stripe with 3 free days and a card
-- on file; Stripe charges the first month when the trial ends unless they cancel first.
-- Run after 024_visit_steps.sql: Supabase → SQL Editor → New query → paste → Run. Safe to re-run.
--
-- While a subscription is "trialing" it has 150 credits in all (about $1.50 of AI), counted in ai_usage
-- under month 'trial' so they never touch a paid month's 1,000. The monthly function below no longer
-- counts trialing subscriptions, so the trial can't spend paid credits by calling it directly.

-- Paid months: the largest allowance among active (not trialing) subscriptions. Same as 022 otherwise.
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
  select max(case when s.plan = 'diamond' then 2500 else 1000 end) into cap
    from public.subscriptions s
    where s.user_id = uid
      and s.status in ('active', 'past_due')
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

-- The trial: 150 credits in all while the calling student's subscription is trialing.
create or replace function public.consume_trial_credits(p_action text)
returns table (allowed boolean, remaining integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  cap integer := 150;
  price integer := public.ai_credit_cost(p_action);
  used integer;
begin
  if uid is null or price = 0 or not exists (
    select 1 from public.subscriptions s
      where s.user_id = uid and s.status = 'trialing'
        and (s.current_period_end is null or s.current_period_end > now())) then
    return query select false, 0;
    return;
  end if;
  insert into public.ai_usage (user_id, month, action, count)
    values (uid, 'trial', 'credits', 0)
    on conflict (user_id, month, action) do nothing;
  select u.count into used from public.ai_usage u
    where u.user_id = uid and u.month = 'trial' and u.action = 'credits'
    for update;
  if used + price > cap then
    return query select false, greatest(0, cap - used);
    return;
  end if;
  update public.ai_usage set count = count + price
    where user_id = uid and month = 'trial' and action = 'credits';
  return query select true, cap - used - price;
end;
$$;
revoke all on function public.consume_trial_credits(text) from public, anon;
grant execute on function public.consume_trial_credits(text) to authenticated;

create or replace function public.refund_trial_credits(p_user uuid, p_action text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.ai_usage
    set count = greatest(0, count - public.ai_credit_cost(p_action))
    where user_id = p_user and month = 'trial' and action = 'credits';
$$;
revoke all on function public.refund_trial_credits(uuid, text) from public, anon, authenticated;
grant execute on function public.refund_trial_credits(uuid, text) to service_role;
