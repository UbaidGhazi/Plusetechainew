-- Every card payment Stripe took (apps/server/app/payments.py), for the revenue on the admin overview: one row for each
-- paid invoice, linked to its account or plan request by the Stripe customer.
create table card_payments (
  invoice_id   text primary key,
  customer_id  text not null,
  amount_cents integer not null check (amount_cents > 0),             -- what the customer paid, taxes included
  setup_cents  integer not null default 0 check (setup_cents >= 0),   -- the one-time setup part, before tax
  paid_at      timestamptz not null,
  test         boolean not null,                                      -- a Stripe test payment: no real money
  created_at   timestamptz not null default now()
);
create index card_payments_paid_idx on card_payments (paid_at);
