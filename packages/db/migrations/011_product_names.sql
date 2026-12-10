-- Product names approved in the website review (docs/website-review-plan.md, step 2).
-- Names only: plan codes, versions, prices and allowances are unchanged.
update plans set name = 'WhatsApp Lead Desk' where code = 'whatsapp_lead_desk_care';
update plans set name = 'Review Assistant' where code = 'review_reply_desk';
update plans set name = 'Booking Assistant' where code = 'booking_assist';
update plans set name = 'Unified Lead Desk' where code = 'phone_web_lead_desk';
