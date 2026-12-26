-- The two emails after a visitor paid for a plan (apps/server/app/plan_emails.py): the confirmation to the
-- customer and the alert to the team. A row is made with the payment, so an email is never forgotten.
create table plan_request_emails (
  plan_request_id uuid not null references plan_requests (id) on delete cascade,
  kind            text not null check (kind in ('customer', 'team')),
  amount_cents    integer check (amount_cents >= 0),  -- what Stripe took, taxes included
  test            boolean not null default false,     -- a Stripe test payment: no real money
  status          text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  attempts        smallint not null default 0,
  last_error      text,
  next_attempt_at timestamptz not null default now(),
  sent_at         timestamptz,
  created_at      timestamptz not null default now(),
  primary key (plan_request_id, kind)
);
create index plan_request_emails_pending_idx on plan_request_emails (next_attempt_at) where status = 'pending';
