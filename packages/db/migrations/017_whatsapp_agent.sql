-- WhatsApp agent (plan Section 12). A business links its WhatsApp number through the gateway; the
-- agent answers from its approved FAQs and collects and updates leads in the existing lead tracker.
-- Unlike the manual WhatsApp source (006), message text is stored here, so staff can read the chat
-- on the lead. Voice note audio is never stored: only what was said, as text.

-- A WhatsApp channel per business, next to voice, web chat and form.
alter table channels drop constraint channels_kind_check;
alter table channels add constraint channels_kind_check
  check (kind in ('voice', 'web_chat', 'form', 'whatsapp'));
-- How the link is doing, shown in the dashboard. Set by the gateway's signed events.
alter table channels add column link_status text
  check (link_status is null or link_status in ('connected', 'reconnecting', 'needs_relink'));
alter table channels add column link_seen_at timestamptz;
create unique index channels_whatsapp_number_idx on channels (phone_number) where kind = 'whatsapp';

-- Conversations count against the plan: one per customer per 24 hours of chat.
alter table usage_events drop constraint usage_events_channel_kind_check;
alter table usage_events add constraint usage_events_channel_kind_check
  check (channel_kind in ('voice', 'web_chat', 'form', 'whatsapp'));
alter table usage_events drop constraint usage_events_kind_check;
alter table usage_events add constraint usage_events_kind_check
  check (kind in ('voice_minutes', 'chat_session', 'ai_reply', 'wa_conversation'));

-- One customer's chat with one business. A new conversation starts after 24 hours of quiet.
create table wa_conversations (
  id               uuid primary key default gen_random_uuid(),
  business_id      uuid not null references businesses (id),
  channel_id       uuid not null references channels (id) on delete cascade,
  customer_phone   text not null check (customer_phone ~ '^[0-9]{7,15}$'),
  customer_name    text check (customer_name is null or char_length(customer_name) <= 100),
  language         text not null default 'en' check (language in ('en', 'fr')),
  ai_replies       smallint not null default 0 check (ai_replies >= 0),
  -- The agent's working memory between turns (step, details being collected). Never shown.
  state            jsonb not null default '{}',
  -- Staff took over: the agent stays quiet in this chat until then.
  paused_until     timestamptz,
  lead_id          uuid references leads (id),
  started_at       timestamptz not null default now(),
  last_message_at  timestamptz not null default now()
);
create index wa_conversations_open_idx on wa_conversations (channel_id, customer_phone, last_message_at desc);
create index wa_conversations_lead_idx on wa_conversations (lead_id);

-- Every message in and out, for the lead page and for checking how the agent did.
create table wa_messages (
  id               bigint generated always as identity primary key,
  conversation_id  uuid not null references wa_conversations (id) on delete cascade,
  direction        text not null check (direction in ('in', 'out')),
  sender           text not null check (sender in ('customer', 'agent', 'staff')),
  kind             text not null default 'text' check (kind in ('text', 'voice', 'other')),
  body             text check (body is null or char_length(body) <= 4000),
  -- How the agent answered: 'faq', 'handoff', 'collect', 'limit', 'fallback' ... (agent messages).
  source           text check (source is null or char_length(source) <= 40),
  created_at       timestamptz not null default now()
);
create index wa_messages_conversation_idx on wa_messages (conversation_id, id);

-- Every signed gateway event, by its stable id: a repeat gets the first answer and changes nothing.
create table wa_events (
  id          text primary key,
  type        text not null,
  attempts    integer not null default 1,
  response    jsonb,
  received_at timestamptz not null default now()
);
