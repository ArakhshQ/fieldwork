-- Internium: the free trial. Every new account has Pro for its first days, with a small credit allowance.
-- Run after 024_visit_steps.sql: Supabase → SQL Editor → New query → paste → Run. Safe to re-run.
--
-- The trial counts from when the account was made, not from first use, and each account gets it once.
-- The server starts it (secret key) the first time a new account opens Internium; students can read only
-- their own row and spend its credits through consume_trial_credits, like the other plans.

create table if not exists public.trial_members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  used integer not null default 0,
  allowance integer not null check (allowance between 0 and 1000)
);

alter table public.trial_members enable row level security;
revoke all on public.trial_members from anon, authenticated;
grant select on public.trial_members to authenticated;
drop policy if exists "own trial" on public.trial_members;
create policy "own trial" on public.trial_members for select to authenticated using (user_id = (select auth.uid()));

-- Start the trial for an account made less than p_days ago. Returns the row as jsonb, or null when the
-- account is too old. An account that already has a trial gets its existing one back.
create or replace function public.start_trial(p_user uuid, p_days integer, p_credits integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  made timestamptz;
  t public.trial_members;
begin
  select * into t from public.trial_members where user_id = p_user;
  if found then
    return to_jsonb(t);
  end if;
  select created_at into made from auth.users where id = p_user;
  if made is null or made <= now() - make_interval(days => least(greatest(p_days, 1), 14)) then
    return null;
  end if;
  insert into public.trial_members (user_id, ends_at, allowance)
    values (p_user, made + make_interval(days => least(greatest(p_days, 1), 14)), least(greatest(p_credits, 0), 1000))
    on conflict (user_id) do nothing;
  select * into t from public.trial_members where user_id = p_user;
  return to_jsonb(t);
end;
$$;

-- Spend trial credits for one use of an AI tool by the calling student.
create or replace function public.consume_trial_credits(p_action text)
returns table (allowed boolean, remaining integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  price integer := public.ai_credit_cost(p_action);
  m public.trial_members;
begin
  select * into m from public.trial_members where user_id = uid for update;
  if not found or price = 0 or m.ends_at <= now() then
    return query select false, 0;
    return;
  end if;
  if m.used + price > m.allowance then
    return query select false, m.allowance - m.used;
    return;
  end if;
  update public.trial_members set used = used + price where user_id = uid;
  return query select true, m.allowance - m.used - price;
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
  update public.trial_members set used = greatest(0, used - public.ai_credit_cost(p_action)) where user_id = p_user;
$$;

do $$
declare f text;
begin
  foreach f in array array['start_trial(uuid, integer, integer)', 'refund_trial_credits(uuid, text)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
end $$;
