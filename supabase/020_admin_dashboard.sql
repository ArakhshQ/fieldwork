-- Internium: the owner's dashboard on /admin (who signed up, what they did, who tried to subscribe)
-- and a feedback form for every student.
-- Run after 019_pilot_open.sql: Supabase → SQL Editor → New query → paste → Run. Safe to re-run.

-- The days a signed-in student opened Internium: one row a day, nothing about what they looked at.
create table if not exists public.active_days (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null default (now() at time zone 'utc')::date,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  primary key (user_id, day)
);
create index if not exists active_days_day on public.active_days (day);
alter table public.active_days enable row level security;
revoke all on public.active_days from anon, authenticated;

create or replace function public.touch_active(p_user uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.active_days (user_id) values (p_user)
    on conflict (user_id, day) do update set last_at = now();
$$;

-- Feedback from the "Send feedback" form (signed in or not).
create table if not exists public.site_feedback (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete cascade,
  email text check (email is null or char_length(email) <= 200),
  kind text not null check (kind in ('idea', 'problem', 'praise', 'other')),
  message text not null check (char_length(message) between 3 and 2000),
  page text check (page is null or char_length(page) <= 100),
  status text not null default 'new' check (status in ('new', 'seen', 'done')),
  created_at timestamptz not null default now()
);
create index if not exists site_feedback_created on public.site_feedback (created_at desc);
alter table public.site_feedback enable row level security;
revoke all on public.site_feedback from anon, authenticated;

create or replace function public.submit_site_feedback(p_user uuid, p_email text, p_kind text, p_message text, p_page text)
returns bigint
language sql
security definer
set search_path = ''
as $$
  insert into public.site_feedback (user_id, email, kind, message, page)
    values (p_user, nullif(left(p_email, 200), ''), p_kind, left(p_message, 2000), nullif(left(p_page, 100), ''))
    returning id;
$$;

create or replace function public.admin_feedback_status(p_id bigint, p_status text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.site_feedback set status = p_status where id = p_id;
$$;

create or replace function public.admin_feedback()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(f) || jsonb_build_object('account', u.email) order by f.created_at desc), '[]'::jsonb)
    from (select * from public.site_feedback order by created_at desc limit 1000) f
    left join auth.users u on u.id = f.user_id;
$$;

-- Everyone with an account, newest first, with a summary of what they've done.
create or replace function public.admin_people(p_limit integer default 2000)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x.p order by x.created_at desc), '[]'::jsonb)
  from (
    select u.created_at, jsonb_build_object(
      'id', u.id,
      'email', u.email,
      'created_at', u.created_at,
      'last_sign_in_at', u.last_sign_in_at,
      'confirmed', u.email_confirmed_at is not null,
      'provider', coalesce(u.raw_app_meta_data ->> 'provider', 'email'),
      'name', pr.name,
      'major', pr.major,
      'level', pr.level,
      'city', pr.city,
      'state', pr.state,
      'saved', (select count(*) from public.saved_opportunities s where s.user_id = u.id),
      'applications', (select count(*) from public.applications a where a.user_id = u.id),
      'applied', (select count(*) from public.applications a where a.user_id = u.id and a.status in ('Applied', 'Interview', 'Offer')),
      'work', coalesce((select jsonb_agg(w.kind order by w.kind) from public.saved_work w where w.user_id = u.id and w.data is not null), '[]'::jsonb),
      'roadmap', exists (select 1 from public.roadmaps r where r.user_id = u.id),
      'resume', exists (select 1 from public.resume_files f where f.user_id = u.id),
      'ai_uses', coalesce((select sum(c.uses) from public.ai_costs c where c.user_id = u.id), 0),
      'ai_usd', coalesce((select round(sum(c.usd), 4) from public.ai_costs c where c.user_id = u.id), 0),
      'tools', coalesce((select jsonb_object_agg(t.tool, t.n) from (select c.tool, sum(c.uses) as n from public.ai_costs c where c.user_id = u.id group by c.tool) t), '{}'::jsonb),
      'days', (select count(*) from public.active_days d where d.user_id = u.id),
      'last_active', (select max(d.last_at) from public.active_days d where d.user_id = u.id),
      'pilot', (select sp.name from public.pilot_members m join public.student_pilots sp on sp.id = m.pilot_id where m.user_id = u.id),
      'subscription', (select jsonb_build_object('status', s.status, 'plan', s.plan, 'ends', s.current_period_end, 'cancelling', s.cancel_at_period_end)
                         from public.subscriptions s where s.user_id = u.id order by s.updated_at desc limit 1),
      'school', (select sc.name from public.school_members sm join public.schools sc on sc.id = sm.school_id where sm.user_id = u.id limit 1),
      'feedback', (select count(*) from public.site_feedback f where f.user_id = u.id) + (select count(*) from public.pilot_feedback f where f.user_id = u.id)
    ) as p
    from auth.users u
    left join public.profiles pr on pr.id = u.id
    order by u.created_at desc
    limit least(greatest(p_limit, 1), 5000)
  ) x;
$$;

-- What happened, newest first (for everyone, or one student), plus a count per day.
-- AI uses are counted per day, so they carry the day only (whole_day = true).
create or replace function public.admin_activity(p_days integer default 30, p_user uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with since as (
    select now() - make_interval(days => least(greatest(p_days, 1), 365)) as t,
           (now() at time zone 'utc')::date - least(greatest(p_days, 1), 365) as d
  ),
  ev as (
    select u.id as user_id, u.created_at as at, 'signup' as kind, coalesce(u.raw_app_meta_data ->> 'provider', 'email') as detail, false as whole_day from auth.users u
    union all select d.user_id, d.first_at, 'visit', null, false from public.active_days d
    union all select s.user_id, s.saved_at, 'saved', s.title, false from public.saved_opportunities s
    union all select a.user_id, a.created_at, 'application', a.title || ' (' || a.status || ')', false from public.applications a
    union all select a.user_id, a.updated_at, 'application_update', a.title || ': ' || a.status, false from public.applications a where a.updated_at > a.created_at + interval '1 minute'
    union all select w.user_id, w.updated_at, 'work', w.kind, false from public.saved_work w where w.data is not null
    union all select r.user_id, r.updated_at, 'roadmap', null, false from public.roadmaps r
    union all select c.user_id, c.day::timestamp at time zone 'utc', 'ai', c.tool || ' ×' || c.uses, true from public.ai_costs c
    union all select m.user_id, m.joined_at, 'pilot', sp.name, false from public.pilot_members m join public.student_pilots sp on sp.id = m.pilot_id
    union all select f.user_id, f.created_at, 'feedback', 'pilot ' || f.kind, false from public.pilot_feedback f
    union all select f.user_id, f.created_at, 'feedback', f.kind, false from public.site_feedback f where f.user_id is not null
    union all select s.user_id, s.updated_at, 'subscription', s.status || coalesce(' (' || s.plan || ')', ''), false from public.subscriptions s
  ),
  recent as (
    select ev.*, u.email
      from ev join auth.users u on u.id = ev.user_id, since
      where ev.at >= since.t - case when ev.whole_day then interval '1 day' else interval '0' end
        and (p_user is null or ev.user_id = p_user)
      order by ev.at desc, ev.kind
      limit case when p_user is null then 600 else 400 end
  ),
  days as (
    select g::date as day from since, generate_series(since.d + 1, (now() at time zone 'utc')::date, interval '1 day') g
  )
  select jsonb_build_object(
    'events', coalesce((select jsonb_agg(jsonb_build_object('user_id', r.user_id, 'email', r.email, 'at', r.at, 'kind', r.kind, 'detail', r.detail, 'whole_day', r.whole_day) order by r.at desc, r.kind) from recent r), '[]'::jsonb),
    'daily', (select jsonb_agg(jsonb_build_object(
        'day', days.day,
        'signups', (select count(*) from auth.users u where (u.created_at at time zone 'utc')::date = days.day and (p_user is null or u.id = p_user)),
        'active', (select count(*) from public.active_days a where a.day = days.day and (p_user is null or a.user_id = p_user)),
        'ai', coalesce((select sum(c.uses) from public.ai_costs c where c.day = days.day and (p_user is null or c.user_id = p_user)), 0)
      ) order by days.day) from days)
  );
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'touch_active(uuid)', 'submit_site_feedback(uuid, text, text, text, text)', 'admin_feedback_status(bigint, text)',
    'admin_feedback()', 'admin_people(integer)', 'admin_activity(integer, uuid)'] loop
    execute 'revoke all on function public.' || f || ' from public, anon, authenticated';
    execute 'grant execute on function public.' || f || ' to service_role';
  end loop;
end $$;
