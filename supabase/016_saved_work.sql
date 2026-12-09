-- Internium: everything a student makes is saved in their account.
-- Run after 015_connect.sql: Supabase → SQL Editor → New query → paste → Run. Safe to re-run.
--
-- Until now the résumé, coach chat, application drafts, sent emails, Connect people and Local Scout
-- results were only in the browser. These two tables keep them with the account, so they come back
-- on any device. Row-level security lets a student reach only their own rows, and everything is
-- deleted with the account.

create table if not exists public.saved_work (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in (
    'resume', 'outreach', 'employers', 'activity', 'assist', 'app-checks', 'coach', 'scout', 'connections', 'connect-last')),
  data jsonb,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  primary key (user_id, kind),
  check (data is null or pg_column_size(data) <= 2000000)
);

-- The résumé file itself (up to 4 MB, stored as base64 text).
create table if not exists public.resume_files (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  type text not null check (char_length(type) <= 120),
  size integer not null check (size between 1 and 4194304),
  saved_at text not null check (char_length(saved_at) <= 40),
  data text not null check (char_length(data) <= 5600000)
);

alter table public.saved_work enable row level security;
alter table public.resume_files enable row level security;

drop policy if exists "own work" on public.saved_work;
create policy "own work" on public.saved_work
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "own resume file" on public.resume_files;
create policy "own resume file" on public.resume_files
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.saved_work, public.resume_files from anon;
grant select, insert, update, delete on public.saved_work, public.resume_files to authenticated;

-- Each change raises the version, so two devices can't silently overwrite each other.
create or replace function public.saved_work_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists saved_work_touch on public.saved_work;
create trigger saved_work_touch before update on public.saved_work
  for each row execute function public.saved_work_touch();
