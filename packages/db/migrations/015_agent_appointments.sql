-- The website agent takes appointment requests too (docs/agent.md, Part 4). The visitor's preferred
-- day and time are on the lead; the team confirms the time. One of each kind per chat, as before.
alter table agent_outbox drop constraint if exists agent_outbox_kind_check;
alter table agent_outbox add constraint agent_outbox_kind_check
  check (kind in ('demo_request', 'appointment', 'handoff', 'notify_me'));
