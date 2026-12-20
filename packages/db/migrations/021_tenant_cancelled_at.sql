-- Revenue on the admin overview (docs/leads-revenue-agents-plan.md, part 2): the day an account was
-- cancelled, so monthly recurring revenue can be shown for past weeks and months. Accounts cancelled
-- before this column existed have none and are left out of past figures.
alter table tenants add column cancelled_at date;
