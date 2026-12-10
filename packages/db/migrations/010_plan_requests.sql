-- Plan request flow (docs/dashboards-plan.md, step 6).

-- A visitor's request for a plan from /signup. No account exists until an admin approves it.
-- Contact details are kept only here, for the admin who reviews the request.
create sequence plan_request_ref_seq;
create table plan_requests (
  id              uuid primary key default gen_random_uuid(),
  ref             text not null unique default ('PR-' || lpad(nextval('plan_request_ref_seq')::text, 6, '0')),
  plan_code       text not null,
  contact_name    text not null check (char_length(contact_name) between 2 and 100),
  contact_email   text not null check (char_length(contact_email) <= 254),
  contact_phone   text check (char_length(contact_phone) <= 20),
  business_name   text not null check (char_length(business_name) between 1 and 120),
  time_zone       text not null,
  note            text check (char_length(note) <= 1000),
  status          text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  idempotency_key uuid not null unique,
  tenant_id       uuid references tenants (id),     -- the account made on approval
  decided_by      uuid references users (id),
  decided_at      timestamptz,
  decision_note   text check (char_length(decision_note) <= 500),
  created_at      timestamptz not null default now()
);
create index plan_requests_pending_idx on plan_requests (created_at) where status = 'pending';

-- An approved account is "onboarding" until the owner finishes setup and an admin activates it.
alter table tenants drop constraint tenants_status_check;
alter table tenants add constraint tenants_status_check check (status in ('onboarding', 'active', 'suspended', 'cancelled'));

-- The owner's "submit for activation" is a change request like the others.
alter table change_requests drop constraint change_requests_kind_check;
alter table change_requests add constraint change_requests_kind_check
  check (kind in ('new_business', 'routing', 'faqs', 'plan_change', 'cancellation', 'activation'));
