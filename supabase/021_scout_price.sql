-- Internium: Local Scout costs fewer credits.
-- Run after 020_admin_dashboard.sql: Supabase → SQL Editor → New query → paste → Run. Safe to re-run.
--
-- The search costs about 2.5 times less to run since 13 Dec 2026, so its credit price follows
-- (it matches CREDIT_COST in lib/pro.mjs):
--   scout      90 → 36
--   scout_city 45 → 18
-- Until this is run, the database still takes 90 credits for a search while the pages say 36.
-- Nothing else changes.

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
