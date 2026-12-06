-- WhatsApp as a lead source (plan Section 10, handoff page 3). Staff log these by hand from the
-- client's WhatsApp Business app; there is no WhatsApp integration and no message text is stored.
alter table leads drop constraint leads_channel_check;
alter table leads add constraint leads_channel_check
  check (channel in ('phone', 'web_form', 'chat', 'manual', 'whatsapp'));
