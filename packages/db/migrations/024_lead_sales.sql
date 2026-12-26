-- Sales facts of Deskavo's and Pulse Tech AI's own leads (docs/marketing-system-plan.md, step 1): which brand
-- the enquiry reached, where it came from, the permission to contact, and the sales stage. Clients' leads never
-- get a row. A lead without a row is at stage New with nothing recorded.
create table lead_sales (
  lead_id       uuid primary key references leads (id) on delete cascade,
  brand         text check (brand in ('deskavo', 'pulse')),  -- null = not recorded
  stage         text not null default 'new'
                check (stage in ('new', 'contacted', 'replied', 'qualified', 'discovery_booked', 'discovery_held',
                                 'proposal', 'won', 'lost')),
  stage_at      timestamptz not null default now(),
  -- From the address the visitor arrived with; null = not recorded.
  utm_source    text check (utm_source is null or char_length(utm_source) <= 100),
  utm_medium    text check (utm_medium is null or char_length(utm_medium) <= 100),
  utm_campaign  text check (utm_campaign is null or char_length(utm_campaign) <= 100),
  referrer_host text check (referrer_host is null or char_length(referrer_host) <= 100),
  consent_at    timestamptz,                                 -- when they agreed to be contacted
  consent_from  text check (consent_from is null or char_length(consent_from) <= 40),
  is_test       boolean not null default false,              -- left out of every report
  version       integer not null default 1 check (version > 0),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index lead_sales_stage_idx on lead_sales (stage);
