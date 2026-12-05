-- Pulse BusinessOS initial schema. Plain Postgres (runs on PGlite locally and Supabase later).
-- Enums are text + CHECK so values can be added without ALTER TYPE.
-- Money is integer cents, CAD. Calendar dates are DATE; moments are TIMESTAMPTZ.

-- Packages from packages/shared/plans.js. A new price is a new version, never an edit.
create table plans (
  code          text not null,
  version       text not null,
  name          text not null,
  monthly_cents integer not null check (monthly_cents >= 0),
  setup_cents   integer not null check (setup_cents >= 0),
  limits_text   text not null,
  allowances    jsonb not null default '{}',
  primary key (code, version)
);

-- A customer account (what Pulse bills). Card details are never stored.
create table tenants (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null check (char_length(name) between 1 and 120),
  status             text not null default 'active' check (status in ('active', 'suspended', 'cancelled')),
  plan_code          text not null,
  plan_version       text not null,
  setup_fee_cents    integer not null default 0 check (setup_fee_cents >= 0),
  monthly_rate_cents integer not null check (monthly_rate_cents >= 0),
  allowances         jsonb not null default '{}',  -- { voiceMinutes, chatSessions } per business per cycle
  private_exception  boolean not null default false,
  activation_date    date not null,
  billing_day        smallint not null default 1 check (billing_day between 1 and 28),
  created_at         timestamptz not null default now(),
  foreign key (plan_code, plan_version) references plans (code, version)
);

-- A business (brand or location) inside a tenant. Leads, channels, FAQs and usage belong here.
create table businesses (
  id                   uuid primary key default gen_random_uuid(),
  tenant_id            uuid not null references tenants (id),
  name                 text not null check (char_length(name) between 1 and 120),
  time_zone            text not null default 'America/Toronto',
  hours                jsonb not null default '{}',
  callback_inbox       text check (callback_inbox is null or char_length(callback_inbox) <= 254),
  fallback_destination text check (fallback_destination is null or char_length(fallback_destination) <= 200),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index businesses_tenant_idx on businesses (tenant_id);

-- People who sign in. Passwords live in Supabase Auth, never here.
create table users (
  id              uuid primary key default gen_random_uuid(),
  email           text not null unique check (email = lower(email) and char_length(email) <= 254),
  name            text not null check (char_length(name) between 1 and 120),
  role            text not null check (role in ('staff', 'admin')),
  status          text not null default 'active' check (status in ('active', 'suspended')),
  auth_user_id    uuid unique,
  created_at      timestamptz not null default now(),
  last_sign_in_at timestamptz
);

-- Which businesses a staff user may see and edit. Every lead query is filtered by this.
create table memberships (
  user_id     uuid not null references users (id) on delete cascade,
  business_id uuid not null references businesses (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, business_id)
);
create index memberships_business_idx on memberships (business_id);

-- Voice, web chat and form, switched independently per business.
create table channels (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references businesses (id) on delete cascade,
  kind            text not null check (kind in ('voice', 'web_chat', 'form')),
  state           text not null default 'on' check (state in ('on', 'off', 'fallback')),
  monthly_limit   integer check (monthly_limit is null or monthly_limit >= 0),
  site_key        text unique,           -- web chat only; public, not a secret
  allowed_domains text[] not null default '{}',
  phone_number    text,
  updated_at      timestamptz not null default now(),
  unique (business_id, kind)
);

-- Approved FAQ answers, versioned as a whole set. The highest version is live.
create table faq_sets (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references businesses (id) on delete cascade,
  version       integer not null check (version > 0),
  approver_name text not null check (char_length(approver_name) between 1 and 120),
  approved_at   timestamptz not null default now(),
  created_by    uuid references users (id),
  unique (business_id, version)
);

create table faqs (
  id         uuid primary key default gen_random_uuid(),
  faq_set_id uuid not null references faq_sets (id) on delete cascade,
  position   smallint not null check (position between 1 and 25),  -- at most 25 per set
  question   text not null check (char_length(question) between 1 and 200),
  answer     text not null check (char_length(answer) between 1 and 1000),
  unique (faq_set_id, position)
);

create sequence lead_ref_seq start 1001;

create table leads (
  id              uuid primary key default gen_random_uuid(),
  ref             text not null unique default ('PL-' || lpad(nextval('lead_ref_seq')::text, 6, '0')),
  business_id     uuid not null references businesses (id),
  channel         text not null check (channel in ('phone', 'web_form', 'chat', 'manual')),
  contact_name    text not null check (char_length(contact_name) between 1 and 100),
  contact_email   text check (contact_email is null or char_length(contact_email) <= 254),
  contact_phone   text check (contact_phone is null or char_length(contact_phone) between 7 and 20),
  request         text not null check (char_length(request) between 1 and 1000),
  owner_id        uuid references users (id),
  status          text not null default 'new'
                  check (status in ('new', 'assigned', 'follow_up_due', 'booked', 'closed')),
  next_action     text check (next_action is null or char_length(next_action) <= 200),
  due_date        date,
  idempotency_key uuid unique,          -- one submission makes one lead
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  version         integer not null default 1 check (version > 0),  -- optimistic locking (409 on mismatch)
  constraint leads_contact_required check (contact_email is not null or contact_phone is not null),
  constraint leads_due_date_required check (due_date is not null or status in ('booked', 'closed'))
);
create index leads_business_status_idx on leads (business_id, status);
create index leads_business_due_idx on leads (business_id, due_date);
create index leads_owner_idx on leads (owner_id);

-- Notes are add-only.
create table notes (
  id         uuid primary key default gen_random_uuid(),
  lead_id    uuid not null references leads (id) on delete cascade,
  author_id  uuid references users (id),   -- null = system
  body       text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index notes_lead_idx on notes (lead_id, created_at);

-- Metered usage. provider_event_id makes repeated provider webhooks count once.
create table usage_events (
  id                uuid primary key default gen_random_uuid(),
  business_id       uuid not null references businesses (id),
  channel_kind      text not null check (channel_kind in ('voice', 'web_chat', 'form')),
  kind              text not null check (kind in ('voice_minutes', 'chat_session', 'ai_reply')),
  quantity          numeric(10, 2) not null check (quantity > 0),
  occurred_at       timestamptz not null,
  provider_event_id text unique,
  session_id        text,
  created_at        timestamptz not null default now()
);
create index usage_events_business_time_idx on usage_events (business_id, occurred_at);

-- Who did what, when: lead history, admin changes, warnings, fallbacks, failed deliveries.
-- Contact corrections record field names, not values (no personal data in logs).
create table activity_log (
  id          bigint generated always as identity primary key,
  tenant_id   uuid references tenants (id),
  business_id uuid references businesses (id),
  actor_id    uuid references users (id),    -- null = system
  action      text not null,
  entity_type text,
  entity_id   uuid,
  level       text not null default 'info' check (level in ('info', 'warning', 'error')),
  details     jsonb not null default '{}',
  created_at  timestamptz not null default now()
);
create index activity_entity_idx on activity_log (entity_type, entity_id, created_at);
create index activity_tenant_idx on activity_log (tenant_id, created_at desc);

-- Notes and the activity log can be added to but never edited.
create function forbid_update() returns trigger language plpgsql as $$
begin
  raise exception '% rows cannot be edited', tg_table_name;
end
$$;
create trigger notes_add_only before update on notes for each row execute function forbid_update();
create trigger activity_add_only before update on activity_log for each row execute function forbid_update();
