-- One email with a new lead's details to the address in LEAD_ALERT_EMAIL (docs/agent.md, Part 7):
-- demo and appointment requests from the website chat and the landing page form. Saved in the same
-- transaction as the lead, sent afterwards, retried on failure. The address itself is never stored.
create table lead_emails (
  id              uuid primary key default gen_random_uuid(),
  lead_id         uuid not null unique references leads (id) on delete cascade,
  business_id     uuid not null references businesses (id) on delete cascade,
  kind            text not null check (kind in ('demo_request', 'appointment', 'handoff', 'inquiry')),
  status          text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  attempts        smallint not null default 0,
  last_error      text check (last_error is null or char_length(last_error) <= 100),  -- short code, no personal data
  next_attempt_at timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  sent_at         timestamptz
);
create index lead_emails_due_idx on lead_emails (status, next_attempt_at);
