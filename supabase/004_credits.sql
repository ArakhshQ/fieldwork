-- Fieldwork: Pro becomes a monthly allowance of AI credits.
-- Run after 003_tools.sql (SQL Editor → New query → paste → Run). Safe to re-run.
-- Credit costs and the allowance match CREDIT_COST and CREDITS.pro in lib/pro.mjs.
-- Credits spent are stored in public.ai_usage as the row with action = 'credits'.

create or replace function public.ai_credit_cost(p_action text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_action
    when 'scout' then 90
    when 'application' then 25
    when 'review' then 20
    when 'briefing' then 15
    when 'email' then 10
    when 'interview' then 5
    when 'letter' then 5
    when 'chat' then 2
    when 'import' then 1
    else 0 end;
$$;

-- Spend credits for one use of an AI tool by the calling student, if they have enough.
create or replace function public.consume_ai_credits(p_action text)
returns table (allowed boolean, remaining integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  cap constant integer := 1000;
  price integer := public.ai_credit_cost(p_action);
  m text := to_char(now() at time zone 'utc', 'YYYY-MM');
  used integer;
begin
  if uid is null or price = 0 then
    return query select false, 0;
    return;
  end if;
  if not exists (
    select 1 from public.subscriptions s
    where s.user_id = uid
      and s.status in ('active', 'trialing', 'past_due')
      and (s.current_period_end is null or s.current_period_end > now())
  ) then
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
    return query select false, cap - used;
    return;
  end if;
  update public.ai_usage set count = count + price
    where user_id = uid and month = m and action = 'credits';
  return query select true, cap - used - price;
end;
$$;
revoke all on function public.consume_ai_credits(text) from public, anon;
grant execute on function public.consume_ai_credits(text) to authenticated;

-- Give credits back when a tool failed before producing anything. Only the
-- server (secret key) can call this, so students can't refill their own credits.
create or replace function public.refund_ai_credits(p_user uuid, p_action text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.ai_usage
    set count = greatest(0, count - public.ai_credit_cost(p_action))
    where user_id = p_user
      and month = to_char(now() at time zone 'utc', 'YYYY-MM')
      and action = 'credits';
$$;
revoke all on function public.refund_ai_credits(uuid, text) from public, anon, authenticated;
grant execute on function public.refund_ai_credits(uuid, text) to service_role;
