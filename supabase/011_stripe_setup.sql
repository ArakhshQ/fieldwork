-- Fieldwork: where the server keeps the Stripe webhook's signing secret.
-- Run after 010_stripe.sql: Supabase → SQL Editor → New query → paste → Run. Safe to re-run.
-- The server makes its own webhook endpoint in Stripe on first start; Stripe shows the signing
-- secret only once, so it's saved here (one row for test mode, one for live). Only the server's
-- secret key can read or write it: no policies, no grants for signed-in or anonymous users.

create table if not exists public.stripe_webhooks (
  mode text primary key check (mode in ('test', 'live')),
  endpoint_id text not null,
  secret text not null,
  url text not null,
  updated_at timestamptz not null default now()
);

alter table public.stripe_webhooks enable row level security;
revoke all on public.stripe_webhooks from anon, authenticated;
