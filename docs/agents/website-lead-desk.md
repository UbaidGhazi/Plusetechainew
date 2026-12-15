# Website Lead Desk — plan to real customers

**Status:** Available now · **Plan:** C$69/month + C$199 setup · **Allowance:** 1 website, 25 approved FAQs, 200 chat sessions · **Code:** `website_lead_desk`

**What the site promises:** an assistant on the customer's website that answers common questions from approved business information, captures inquiries and hands complex requests to the team.

## Today
- Works end to end locally: the chat loader `/widget.js` on an allowed domain, answers only from the business's approved FAQs, price and unknown questions handed to staff, the 11th message and any failure get the contact form, monthly session cap, a lead in the tracker, staff alerts queued.
- Tested: acceptance rows 6 and 9 pass (`docs/acceptance-matrix.md`).
- Missing: the API is not hosted (the Vercel link has no `/api`), alerts are logged not emailed, never installed on a real customer website.

## Steps
1. **Foundations** (shared with every agent, `docs/three-agents-plan.md` Phase 0): API hosted with Supabase sign-in, email provider for alerts, retention periods, manual invoicing.
2. **Test site:** install on a Deskavo-owned test website first. Check phone and computer, keyboard use, and that the widget refuses to load on any other domain.
3. **Admin setup for a pilot business:** business profile, up to 25 FAQs written with the customer and approved (versioned), allowed domain, callback inbox, monthly chat limit, staff accounts.
4. **Install** the one-line snippet on the pilot's website (or send it to their web person with instructions).
5. **Acceptance on staging with the real site:** approved FAQ answered word for word; unknown and price questions handed to staff; 11th message gets the form; cap reached shows the form; alert email arrives; lead appears with owner and due time; nothing from another business visible.
6. **Launch gate** (`docs/handoff/launch-gate.md`) filled and signed, then activate.
7. **Two-week watch:** sessions used, unanswered questions (turn the common ones into new FAQs, within 25), failed alerts, follow-up times.

## Decisions
- Email provider (shared).
- Optional later: let an AI model choose among approved FAQs (as the demo can with a model key). Still never writes its own answers.

## Rules that must hold
- Answers only from approved FAQs; nothing invented; labelled as AI from the first message.
- Prices, advice and anything new go to staff.
- No chat message text is stored; only the lead details the visitor gives.

## Done means
Acceptance rows 6 and 9 pass on staging with a real website and real email, the launch gate is signed, and the pilot runs two weeks with no open privacy or core-flow defect.
