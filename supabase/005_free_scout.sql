-- Internium: the free daily Local Scout search, counted in the database.
-- Run after 004_credits.sql (SQL Editor → New query → paste → Run). Safe to re-run.
--
-- Free students get one Local Scout search a day, and all free searches together
-- have a daily cap. Keeping the count here (not in the server's memory) means a
-- restart or redeploy doesn't reset it. Only the server (secret key) can call
-- these functions; students can't read or change the counts.

create table if not exists public.free_scout_log (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  primary key (user_id, day)
);
alter table public.free_scout_log enable row level security;
revoke all on public.free_scout_log from anon, authenticated;

create table if not exists public.free_scout_days (
  day date primary key,
  runs integer not null default 0,
  usd numeric(10, 4) not null default 0
);
alter table public.free_scout_days enable row level security;
revoke all on public.free_scout_days from anon, authenticated;

-- Reserve today's free search for a student. Returns 'ok', 'used' (they already
-- searched today) or 'busy' (all free searches for today are used up).
create or replace function public.claim_free_scout(p_user uuid, p_max_runs integer, p_max_usd numeric)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'utc')::date;
  d public.free_scout_days;
begin
  insert into public.free_scout_days (day) values (today) on conflict (day) do nothing;
  select * into d from public.free_scout_days where day = today for update;
  if exists (select 1 from public.free_scout_log where user_id = p_user and day = today) then
    return 'used';
  end if;
  if d.runs >= p_max_runs or d.usd >= p_max_usd then
    return 'busy';
  end if;
  insert into public.free_scout_log (user_id, day) values (p_user, today);
  update public.free_scout_days set runs = runs + 1 where day = today;
  return 'ok';
end;
$$;

-- Record what a free search cost. When it found nothing or failed (p_keep false),
-- the student gets their free search back.
create or replace function public.finish_free_scout(p_user uuid, p_cost numeric, p_keep boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'utc')::date;
begin
  update public.free_scout_days
    set usd = usd + greatest(0, coalesce(p_cost, 0)),
        runs = case when p_keep then runs else greatest(0, runs - 1) end
    where day = today;
  if not p_keep then
    delete from public.free_scout_log where user_id = p_user and day = today;
  end if;
end;
$$;

revoke all on function public.claim_free_scout(uuid, integer, numeric) from public, anon, authenticated;
revoke all on function public.finish_free_scout(uuid, numeric, boolean) from public, anon, authenticated;
grant execute on function public.claim_free_scout(uuid, integer, numeric) to service_role;
grant execute on function public.finish_free_scout(uuid, numeric, boolean) to service_role;
