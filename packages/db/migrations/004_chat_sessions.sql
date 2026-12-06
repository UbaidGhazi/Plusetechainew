-- Chat widget sessions (plan Section 8, spec 10). The visitor's browser makes up the session id;
-- the server counts AI replies here, so refreshing the page or sending messages in parallel
-- cannot get past 10 replies per session. No message text is stored.
create table chat_sessions (
  id          uuid not null,                 -- from the widget, kept in the visitor's sessionStorage
  channel_id  uuid not null references channels (id) on delete cascade,
  business_id uuid not null references businesses (id),
  replies     smallint not null default 0 check (replies >= 0),
  started_at  timestamptz not null default now(),
  primary key (channel_id, id)
);
create index chat_sessions_business_idx on chat_sessions (business_id, started_at);
