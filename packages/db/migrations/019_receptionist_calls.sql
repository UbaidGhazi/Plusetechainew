-- Deskavo's AI receptionist (docs/ai-receptionist-improvements.md, steps 2 and 6).
--
-- 1. Leads from phone calls are emailed to LEAD_ALERT_EMAIL like website leads.
alter table lead_emails drop constraint lead_emails_kind_check;
alter table lead_emails add constraint lead_emails_kind_check
  check (kind in ('demo_request', 'appointment', 'handoff', 'inquiry', 'phone_demo', 'phone_message', 'phone_callback'));

-- 2. One row per call, written when the call ends: when, how long, how it ended, a short summary.
-- No audio and no transcript are stored. caller_phone is the number Twilio gives (null on browser
-- test calls); it is used for the per-number call limit and shown to admins only.
create table receptionist_calls (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null references businesses (id) on delete cascade,
  call_sid         text not null unique check (char_length(call_sid) <= 64),
  caller_phone     text check (caller_phone is null or char_length(caller_phone) <= 20),
  test             boolean not null default false,
  started_at       timestamptz not null,
  ended_at         timestamptz not null,
  duration_seconds integer not null check (duration_seconds >= 0),
  outcome          text not null check (outcome in ('demo_request', 'callback', 'transferred', 'no_details', 'missed', 'test', 'failed')),
  end_reason       text not null check (char_length(end_reason) <= 60),
  summary          text check (summary is null or char_length(summary) <= 600),
  lead_id          uuid references leads (id) on delete set null,
  created_at       timestamptz not null default now()
);
create index receptionist_calls_business_started_idx on receptionist_calls (business_id, started_at desc);
create index receptionist_calls_caller_started_idx on receptionist_calls (caller_phone, started_at desc);
