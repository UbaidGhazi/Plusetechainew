-- The website agent (docs/agent.md), step 3: AI calls per business per day, for the daily cap
-- (past it the agent answers from approved text only) and for the admin's cost view in step 7.
create table agent_ai_usage (
  business_id uuid not null references businesses (id) on delete cascade,
  day         date not null,
  calls       integer not null default 0 check (calls >= 0),
  primary key (business_id, day)
);
