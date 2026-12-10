-- Business dashboard (docs/dashboards-plan.md, step 3).

-- Requests a subscriber sends to Pulse: a new business or location, routing or FAQ changes, a plan
-- change or a cancellation. Nothing changes until an admin approves (admin panel, step 4).
create table change_requests (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references tenants (id),
  business_id  uuid references businesses (id),   -- null for a new business or a whole-account request
  kind         text not null check (kind in ('new_business', 'routing', 'faqs', 'plan_change', 'cancellation')),
  details      jsonb not null default '{}',
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  requested_by uuid references users (id),
  decided_by   uuid references users (id),
  decided_at   timestamptz,
  created_at   timestamptz not null default now()
);
create index change_requests_tenant_idx on change_requests (tenant_id, created_at desc);
create index change_requests_pending_idx on change_requests (status) where status = 'pending';

-- Billing status, set by admins by hand (manual invoices; no card data, no automatic charges).
alter table tenants add column setup_fee_received boolean not null default false;
alter table tenants add column invoice_status text not null default 'not_sent'
  check (invoice_status in ('not_sent', 'sent', 'paid', 'overdue'));

-- Whether a person gets email alerts for leads (Settings). Removed people keep their history.
alter table users add column notify_email boolean not null default true;
alter table users drop constraint users_status_check;
alter table users add constraint users_status_check check (status in ('active', 'suspended', 'removed'));
