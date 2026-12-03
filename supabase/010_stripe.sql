-- Fieldwork: Pro billing moves from Paddle to Stripe.
-- Run after 002_billing.sql: Supabase → SQL Editor → New query → paste → Run. Safe to re-run.
-- The subscriptions table keeps its shape; columns get provider-neutral names, and every
-- function that grants Pro (consume_ai_credits, consume_ai_quota) keeps working unchanged,
-- because they only read user_id, status and current_period_end.

do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'subscriptions' and column_name = 'paddle_subscription_id') then
    alter table public.subscriptions rename column paddle_subscription_id to subscription_id;
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'subscriptions' and column_name = 'paddle_customer_id') then
    alter table public.subscriptions rename column paddle_customer_id to customer_id;
  end if;
end $$;

alter table public.subscriptions add column if not exists provider text not null default 'stripe';
alter table public.subscriptions add column if not exists cancel_at_period_end boolean not null default false;
create index if not exists subscriptions_customer on public.subscriptions (customer_id);

-- Students still read only their own rows; only the server (secret key) writes.
revoke all on public.subscriptions from anon, authenticated;
grant select on public.subscriptions to authenticated;
