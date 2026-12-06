-- Alerts to staff (plan Section 6): a lead assigned to them, or a new landing-page inquiry.
-- Written in the same transaction as the change that causes them, then sent by the API's
-- notifier, which retries failures and records them in the activity log.
-- No message text is stored: it is built from the lead when sent.
create table notifications (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references users (id) on delete cascade,
  kind            text not null check (kind in ('lead.assigned', 'lead.new')),
  lead_id         uuid not null references leads (id) on delete cascade,
  business_id     uuid not null references businesses (id),
  channel         text not null default 'email' check (channel in ('email')),
  status          text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  attempts        smallint not null default 0,
  last_error      text check (last_error is null or char_length(last_error) <= 100),  -- short code, no personal data
  next_attempt_at timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  sent_at         timestamptz
);
create index notifications_due_idx on notifications (status, next_attempt_at);
create index notifications_lead_idx on notifications (lead_id);
