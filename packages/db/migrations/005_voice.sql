-- Phone receptionist (plan Section 9, handoff pages 4-6). Audio is never recorded or stored here.

-- One row per inbound call on a voice number. business_id stays null until the caller picks a
-- business from the menu; nothing about the caller is kept before that.
create table voice_calls (
  id               text primary key,               -- the provider's call id
  phone_number     text not null,                  -- the number called (digits only)
  tenant_id        uuid references tenants (id),
  business_id      uuid references businesses (id),
  channel_id       uuid references channels (id),
  state            text not null default 'menu'
                   check (state in ('menu', 'ai', 'capture_name', 'capture_number', 'capture_reason', 'ended')),
  menu_attempts    smallint not null default 0,
  number_attempts  smallint not null default 0,
  -- Name, number and reason while the caller is giving them; cleared once the lead is saved.
  capture          jsonb not null default '{}',
  outcome          text check (outcome in ('callback', 'unclear', 'voicemail', 'no_fallback', 'hung_up', 'unavailable', 'no_number')),
  ai_started_at    timestamptz,                    -- metering starts when the AI session starts
  ai_ended_at      timestamptz,
  reserved_seconds integer check (reserved_seconds is null or reserved_seconds >= 0),
  ai_seconds       integer check (ai_seconds is null or ai_seconds >= 0),
  provider_seconds integer check (provider_seconds is null or provider_seconds >= 0),
  lead_id          uuid references leads (id),
  started_at       timestamptz not null default now(),
  ended_at         timestamptz
);
create index voice_calls_live_idx on voice_calls (business_id) where ai_started_at is not null and ai_ended_at is null;

-- Every signed provider event, by its stable id: a repeat gets the first answer and changes nothing.
create table voice_events (
  id          text primary key,
  call_id     text not null,
  type        text not null,
  attempts    integer not null default 1,
  response    jsonb,
  received_at timestamptz not null default now()
);
create index voice_events_call_idx on voice_events (call_id, received_at);
