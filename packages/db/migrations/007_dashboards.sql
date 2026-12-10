-- Three dashboards (docs/dashboards-plan.md, step 1).
-- Roles: admin and lead_staff work for Pulse Tech AI; owner and business_staff belong to a subscriber.
-- A subscriber's people carry their tenant, so the API never has to guess it from memberships.
alter table users drop constraint users_role_check;
update users set role = 'business_staff' where role = 'staff';
alter table users add constraint users_role_check
  check (role in ('admin', 'lead_staff', 'owner', 'business_staff'));
alter table users add column tenant_id uuid references tenants (id);
alter table users add constraint users_tenant_by_role
  check ((role in ('owner', 'business_staff')) = (tenant_id is not null));
create index users_tenant_idx on users (tenant_id);

-- Pulse Tech AI's own account (its demo requests and enquiries). It has no subscription.
alter table tenants add column internal boolean not null default false;

-- The plan each subscriber business is on. Changing a plan is an update here (logged in
-- activity_log); the plan rows themselves are versioned and never edited.
-- closed_screens: screens the plan opens that an admin has closed for this business.
create table subscriptions (
  business_id     uuid primary key references businesses (id) on delete cascade,
  tenant_id       uuid not null references tenants (id),
  plan_code       text not null,
  plan_version    text not null,
  activation_date date not null,
  billing_day     smallint not null default 1 check (billing_day between 1 and 28),
  closed_screens  text[] not null default '{}',
  updated_at      timestamptz not null default now(),
  foreign key (plan_code, plan_version) references plans (code, version)
);
create index subscriptions_tenant_idx on subscriptions (tenant_id);
