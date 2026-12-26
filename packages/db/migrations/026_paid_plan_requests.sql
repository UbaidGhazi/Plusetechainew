-- A visitor can pay by card right after asking for a plan (/signup). On approval the account takes these over.
alter table plan_requests add column stripe_customer_id text unique;
alter table plan_requests add column stripe_subscription_id text unique;
alter table plan_requests add column paid_at timestamptz;
