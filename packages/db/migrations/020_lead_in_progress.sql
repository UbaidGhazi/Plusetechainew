-- Leads (docs/leads-revenue-agents-plan.md, part 1): "In progress" means someone is working on the
-- lead. Assigned stays for leads given to an owner but not started.
alter table leads drop constraint leads_status_check;
alter table leads add constraint leads_status_check
  check (status in ('new', 'assigned', 'in_progress', 'follow_up_due', 'booked', 'closed'));
