-- Internium: an optional profile photo.
-- Run after 011_stripe_setup.sql: Supabase → SQL Editor → New query → paste → Run. Safe to re-run.
-- The browser shrinks the photo to a 256 × 256 JPEG (about 15–40 KB) before saving it, so it's
-- kept as a data URL on the profile row; the check below refuses anything else or anything large.
-- Row-level security on profiles already limits each student to their own row.

alter table public.profiles add column if not exists photo text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_photo_check') then
    alter table public.profiles add constraint profiles_photo_check check (
      photo is null
      or (char_length(photo) <= 90000 and photo ~ '^data:image/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$')
    );
  end if;
end $$;
