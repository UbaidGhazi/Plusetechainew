-- WhatsApp handoff (plan Section 12, step 7). Staff get a "customer waiting" alert when a WhatsApp
-- customer already on a lead needs a person again (a question the FAQs don't answer, a booking, or
-- asking for someone). A new lead still sends the usual lead.new alert.
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check
  check (kind in ('lead.assigned', 'lead.new', 'lead.waiting'));
