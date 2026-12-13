-- FridgeChef: Stripe billing for the paid plan.
-- Run once in the Supabase SQL Editor (safe to run again), after 0004_usage_limits.sql.
--
-- Links each signed-in person to their Stripe customer, so the Customer Portal
-- and Stripe webhooks can find them. Only the server writes here, with the
-- project's secret key (netlify/functions/billing.mts). People can read only
-- their own row (the Plan screen uses it to show "Manage subscription").
--
-- The plan itself stays in public.user_plans (plan, paid_until); the webhook
-- sets it from the subscription in Stripe.

create table if not exists public.billing_customers (
  user_id                uuid primary key references auth.users (id) on delete cascade,
  stripe_customer_id     text not null unique,
  stripe_subscription_id text,
  -- Stripe's subscription status: active, trialing, past_due, canceled, unpaid, ...
  subscription_status    text,
  cancel_at_period_end   boolean not null default false,
  current_period_end     timestamptz,
  updated_at             timestamptz not null default now()
);

alter table public.billing_customers enable row level security;

drop policy if exists billing_customers_read_own on public.billing_customers;
create policy billing_customers_read_own on public.billing_customers
  for select to authenticated using (user_id = auth.uid());

revoke all on public.billing_customers from anon, authenticated;
grant select on public.billing_customers to authenticated;
grant select, insert, update, delete on public.billing_customers to service_role;

notify pgrst, 'reload schema';
