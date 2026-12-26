-- Card payments through Stripe (apps/server/app/payments.py). Stripe keeps the cards; Deskavo keeps only which
-- Stripe customer and subscription belong to an account. No subscription id: the account is invoiced by hand.
alter table tenants add column stripe_customer_id text unique;
alter table tenants add column stripe_subscription_id text unique;
