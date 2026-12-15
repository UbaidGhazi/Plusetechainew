-- The website agent (docs/agent.md), step 2: what the agent knows, as searchable passages.
--
-- Knowledge is versioned per business. A new version starts as a draft and is never searched;
-- when an admin approves it, it becomes the published version and the previous one is retired.
-- Only the published version is searched, always filtered by business in the query itself.

create table agent_knowledge_versions (
  business_id      uuid not null references businesses (id) on delete cascade,
  version          integer not null check (version > 0),
  status           text not null default 'draft' check (status in ('draft', 'published', 'retired')),
  embedding_model  text not null,             -- the embeddings these passages were made with
  passages         integer not null default 0,
  created_by       uuid references users (id),
  approved_by      uuid references users (id),
  approved_at      timestamptz,
  created_at       timestamptz not null default now(),
  primary key (business_id, version)
);
-- At most one published version per business.
create unique index agent_knowledge_one_published on agent_knowledge_versions (business_id) where status = 'published';

-- One passage: a plan, an approved answer, a fact about the business. source is a stable key
-- ("plan:ai_receptionist", "faq:3"), so a passage keeps its identity when its wording changes.
create table agent_passages (
  id          uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  version     integer not null,
  source      text not null check (char_length(source) between 1 and 100),
  kind        text not null check (kind in ('plan', 'about', 'faq', 'page', 'policy')),
  locale      text not null default 'en' check (locale in ('en', 'fr')),
  title       text not null check (char_length(title) between 1 and 200),
  body        text not null check (char_length(body) between 1 and 4000),
  url         text check (url is null or url ~ '^/[A-Za-z0-9/_#?=&.-]*$'),  -- a page on the same site
  part        integer not null default 1,   -- long texts are split into parts
  embedding   vector(768) not null,
  -- Word search, used together with the vector search. Words in the title count more.
  words       tsvector generated always as (setweight(to_tsvector('simple', title), 'A') || setweight(to_tsvector('simple', body), 'B')) stored,
  foreign key (business_id, version) references agent_knowledge_versions (business_id, version) on delete cascade,
  unique (business_id, version, source, locale, part)
);
create index agent_passages_scope_idx on agent_passages (business_id, version);
create index agent_passages_words_idx on agent_passages using gin (words);
