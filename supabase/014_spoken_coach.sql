-- Internium: the spoken coach (natural voice from ElevenLabs).
-- Run after 013_voice_and_cities.sql: Supabase → SQL Editor → New query → paste → Run. Safe to re-run.
--
-- Adds one credit price (it matches CREDIT_COST in lib/pro.mjs):
--   speech 6: one spoken coach reply in the natural voice (up to 600 characters)
-- Voice search's own short spoken lines cost no credits, so nothing else changes.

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
    when 'speech' then 6
    when 'interview' then 5
    when 'letter' then 5
    when 'chat' then 2
    when 'import' then 1
    when 'voice' then 1
    else 0 end;
$$;
