# WhatsApp Lead Desk — plan to real customers

**Status:** Available now · **Plan:** C$39/month, no setup fee · **Allowance:** 4 saved-reply updates and 1 greeting or away-message update · **Code:** `whatsapp_lead_desk_care`

**What the site promises:** professional greetings, saved replies, away messages and structured lead management, so WhatsApp conversations become organized opportunities. Staff read and answer every chat.

## Today
- Interactive demo works (customer and staff views, saved replies, labels, booking as a staff step).
- Setup guides exist in `docs/whatsapp/` (profile, messages, labels and tracker, walkthrough, acceptance).
- No integration by design: staff use the customer's own WhatsApp Business app; leads are logged in the Deskavo tracker by staff.
- Missing: a rehearsed real setup, a consistent click-to-chat link and QR code per customer, the acceptance run on a real phone.

## Steps
1. **Foundations** (shared): API hosted so staff can log leads in the tracker; staff accounts.
2. **Rehearse the setup** on a Deskavo test phone using `docs/whatsapp/walkthrough.md`: business profile, hours, greeting, away message, 8 saved replies, labels.
3. **Link and QR tool** (small admin feature): makes the customer's `wa.me` click-to-chat link with a prefilled message and a QR code to download, so every customer gets the same.
4. **Acceptance on the test phone** (`docs/whatsapp/acceptance.md`): a quote inquiry gets the right greeting (away message out of hours); staff reply with an edited saved reply, label it and log it in the tracker; review page 10 row 3: correct classification and routing.
5. **Pilot setup with the customer present.** They keep their own codes and passwords; Deskavo never holds them.
6. **Monthly care:** the allowance covers 4 saved-reply updates and 1 greeting or away-message update; track them as change requests in admin.

## Decisions
- Later, separate: connect Meta's WhatsApp Business Platform so leads log themselves. Needs Meta business verification, per-conversation charges and a new integration. Not needed for launch.

## Rules that must hold
- Nothing replies on its own after the first automatic greeting or away message: it is not a chatbot.
- WhatsApp messages are not stored by Deskavo; only the lead details staff enter.

## Done means
The acceptance checklist passes on a real phone, one pilot business is set up and uses the tracker for two weeks, and the setup session is documented well enough for someone else to repeat it.
