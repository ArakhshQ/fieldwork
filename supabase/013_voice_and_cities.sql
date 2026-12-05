-- Internium: voice search and Local Scout across several cities.
-- Run after 012_profile_photo.sql: Supabase → SQL Editor → New query → paste → Run. Safe to re-run.
--
-- 1. Credit prices (they match CREDIT_COST in lib/pro.mjs). This also adds 'form' (reading an
--    application form, 30), which lib/pro.mjs charged but the database didn't know yet, so the
--    form reader was refused for subscribers.
--      scout_city 45: each extra city in one Pro Local Scout search
--      voice       1: understanding one spoken search (Pro)
-- 2. The free voice try: every free account may search by voice once. Only the server (secret
--    key) can call these functions; students can't read or reset the record.

create or replace function public.ai_credit_cost(p_action text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_action
    when 'scout' then 90
    when 'scout_city' then 45
    when 'form' then 30
    when 'application' then 25
    when 'review' then 20
    when 'briefing' then 15
    when 'email' then 10
    when 'interview' then 5
    when 'letter' then 5
    when 'chat' then 2
    when 'import' then 1
    when 'voice' then 1
    else 0 end;
$$;

create table if not exists public.free_voice_uses (
  user_id uuid primary key references auth.users (id) on delete cascade,
  used_at timestamptz not null default now()
);
alter table public.free_voice_uses enable row level security;
revoke all on public.free_voice_uses from anon, authenticated;

-- Take the free voice try. Returns 'ok' the first time and 'used' after that.
create or replace function public.claim_free_voice(p_user uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.free_voice_uses (user_id) values (p_user) on conflict (user_id) do nothing;
  if found then
    return 'ok';
  end if;
  return 'used';
end;
$$;

-- Give the try back when nothing usable came of it (the AI failed or nothing was understood).
create or replace function public.release_free_voice(p_user uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.free_voice_uses where user_id = p_user;
$$;

revoke all on function public.claim_free_voice(uuid) from public, anon, authenticated;
revoke all on function public.release_free_voice(uuid) from public, anon, authenticated;
grant execute on function public.claim_free_voice(uuid) to service_role;
grant execute on function public.release_free_voice(uuid) to service_role;
