-- The website agent (docs/agent.md), step 1: vector search and saved chats.
-- Deskavo's own website is the first business that runs it (Pulse Tech AI Sales).

-- pgvector: real Postgres and Supabase have it; local PGlite loads it in packages/db/src/client.js.
create extension if not exists vector;

-- One chat with the agent. state is the conversation's saved graph state (language, the demo
-- request being filled in, and so on). version rises on every saved turn, so two messages that
-- arrive at the same moment cannot overwrite each other's state. Chats, their messages and their
-- outbox rows are deleted after delete_after (privacy: kept only as long as needed).
create table agent_chats (
  id            uuid primary key default gen_random_uuid(),
  business_id   uuid not null references businesses (id) on delete cascade,
  locale        text not null default 'en' check (locale in ('en', 'fr')),
  state         jsonb not null default '{}',
  turns         integer not null default 0 check (turns >= 0),
  version       integer not null default 0,
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  delete_after  timestamptz not null
);
create index agent_chats_business_idx on agent_chats (business_id, created_at desc);
create index agent_chats_delete_idx on agent_chats (delete_after);

-- Each visitor message and the reply it got. The browser sends a new message_id per message:
-- sending the same one again returns the saved reply instead of answering twice.
create table agent_messages (
  chat_id       uuid not null references agent_chats (id) on delete cascade,
  message_id    uuid not null,
  position      integer not null,
  visitor_text  text not null check (char_length(visitor_text) between 1 and 2000),
  reply         jsonb not null,
  created_at    timestamptz not null default now(),
  primary key (chat_id, message_id),
  unique (chat_id, position)
);

-- Work the agent hands to the team (a demo request, a "talk to a person", a "notify me"). Saved in
-- the same transaction as the chat turn, then delivered as a lead with retries; after repeated
-- failures it waits in "review" for the admin. One of each kind per chat.
create table agent_outbox (
  id            uuid primary key default gen_random_uuid(),
  chat_id       uuid not null references agent_chats (id) on delete cascade,
  business_id   uuid not null references businesses (id) on delete cascade,
  kind          text not null check (kind in ('demo_request', 'handoff', 'notify_me')),
  payload       jsonb not null,
  status        text not null default 'pending' check (status in ('pending', 'delivered', 'review')),
  attempts      integer not null default 0,
  due_at        timestamptz not null default now(),
  lead_id       uuid references leads (id) on delete set null,
  last_error    text check (last_error is null or char_length(last_error) <= 200),
  created_at    timestamptz not null default now(),
  unique (chat_id, kind)
);
create index agent_outbox_due_idx on agent_outbox (status, due_at);
