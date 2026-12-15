# Plan: take the three agents from demo to real customers

The three products with their own pages and demos: **Website Lead Desk**, **WhatsApp Lead Desk** and **AI Receptionist**. This plan takes each one from "works in the demo" to "a paying business uses it every day". Each phase starts only after your approval, and anything paid or public needs Babatunde's approval too (`docs/handoff/services.md`).

## Where each one stands today

| Agent | Works today | Missing for real customers |
|---|---|---|
| Website Lead Desk | Chat widget on a customer's site (`/widget.js`), answers only from approved FAQs, hands price and unknown questions to staff, contact form, monthly cap, leads in the tracker, staff alerts queued | A hosted API (blank on Vercel today), real email for alerts, a tested install on a real customer site |
| WhatsApp Lead Desk | Interactive demo; setup guides in `docs/whatsapp/` (profile, messages, labels, tracker, walkthrough, acceptance) | No code is needed by design: staff reply in the customer's own WhatsApp Business app and log leads in the tracker. Missing: a rehearsed setup session, a click-to-chat link and QR code per customer, the acceptance run on a real phone |
| AI Receptionist | Complete call logic behind a provider-neutral contract (`/api/voice/events`, signed events): business menu on a shared number, FAQ answers, callback capture, summary to the right inbox, caps, voicemail fallback, usage reconciliation. Tested with the simulator only | A phone service (number, speech recognition, text-to-speech), and the adapter that turns that service's webhooks into Deskavo's signed events and Deskavo's replies into its call instructions. Real-call testing |

## Phase 0 — Shared foundations (all three need these)

| # | Work | Who |
|---|---|---|
| 0.1 | **Host the API** on staging with Supabase sign-in (`docs/api-hosting-plan.md`, steps A to C). Clears blocker B-7. | You (accounts, secrets), me (code, tests) |
| 0.2 | **Email provider** for staff alerts and callback summaries (today they are logged, not sent). Write the sender for the chosen provider; test delivery, retries and the "alerts off" setting. | Decision: you + Babatunde. Code: me |
| 0.3 | **Retention and deletion periods** (`docs/handoff/retention.md` is blank) and where data is hosted (Canada recommended). The site's privacy section is updated to match. | Decision: management |
| 0.4 | **Billing without checkout:** a manual invoice process (plan, setup fee, billing day, 80% and cap rules) until payments are built (B-2). Cancellation terms decided (decision 3). | Decision: management. Wording on the site: me |
| 0.5 | **Onboarding flow, end to end on staging:** visitor requests a plan → admin approves → business profile → FAQs written and approved → routing (callback inbox, fallback) → launch gate (`docs/handoff/launch-gate.md`) → activation. | Me (fix gaps), you (dry run as admin) |
| 0.6 | **Monitoring:** API health check, error alerts to you, daily check of failed deliveries and usage warnings (the admin overview already counts them). | Me |

## Phase 1 — Website Lead Desk (first: closest to ready)

1. Pick a pilot business (or a Deskavo-owned test website first).
2. In admin: create the business, enter and approve up to 25 FAQs, set the allowed website domain, callback inbox and monthly chat limit.
3. Add the one-line install snippet to the website; check it on phone and computer, including that it refuses to load on any other domain.
4. Run acceptance rows 6 and 9 against staging with the real site: approved FAQ answered, unknown and price questions handed to staff, 11th message gets the contact form, cap behaviour, alert email received, lead in the tracker.
5. Fill in the launch gate, activate, and watch the first two weeks (usage, failed alerts, unanswered questions to turn into new FAQs).

## Phase 2 — WhatsApp Lead Desk (second: needs process, not code)

1. Rehearse the setup session from `docs/whatsapp/walkthrough.md` on a Deskavo test phone: profile, hours, greeting, away message, 8 saved replies, labels.
2. Add a small admin tool that makes the customer's click-to-chat link and QR code (`wa.me` link with a prefilled message), so every customer gets the same thing.
3. Run `docs/whatsapp/acceptance.md` on the real test phone: a quote inquiry gets the right greeting, staff reply with a saved reply, label it, and log it in the tracker as a lead.
4. Pilot with one business: the setup is done with them present, and they keep their own codes and passwords (Deskavo never holds them).
5. **Later, separate decision:** connecting the WhatsApp Business Platform (Meta's API) so leads log themselves. It needs Meta business verification, per-conversation charges and a new integration. Not needed for launch.

## Phase 3 — AI Receptionist (third: the most work)

1. **Choose the phone service** (decision; paid; Babatunde approves). It must offer: Canadian numbers, webhooks for incoming calls, keypad and speech input, text-to-speech, call transfer to voicemail, signed webhooks, and usage reports. Recording must be possible to keep **off**.
2. **Build the adapter** (`apps/voice`): the service's webhook → Deskavo's signed `call.started` / `call.input` / `call.ended` / `usage.reported` events; Deskavo's `say` / `gather` / `voicemail` / `hangup` replies → the service's call instructions. Tested with recorded sample webhooks, then the existing simulator tests run through it.
3. **Staging number:** one test number with two sample businesses on the menu. Real calls test: the AI says it is an AI, menu choice, FAQ answer, callback captured, summary email to the right inbox only, voicemail fallback when the service fails, cap at the limit, minutes reconciled with the service's report.
4. **Accessibility and privacy check:** clear speech, a way to reach a person (callback or voicemail), no audio stored, caller details only in the lead.
5. Pilot with one business on its own number; watch minutes, failed calls and callback times for two weeks before opening it to others.

## Order and what each phase unlocks

| Order | Phase | Unlocks |
|---|---|---|
| 1 | Phase 0 | Sign-in and dashboards online; alerts actually sent |
| 2 | Phase 1 | First paying customer possible (Website Lead Desk) |
| 3 | Phase 2 | WhatsApp Lead Desk customers |
| 4 | Phase 3 | AI Receptionist customers, and then Unified Lead Desk (phone + website together) |

Phases 1 and 2 can run side by side once Phase 0 is done, since Phase 2 is mostly process.

## Decisions needed (in order)

1. Hosting stack approval (in progress: Supabase, Fly.io, Vercel).
2. Email provider.
3. Retention periods and data location.
4. Invoicing and cancellation terms.
5. Phone service for the AI Receptionist.
6. Later: WhatsApp Business Platform integration, yes or no.

## Done means

Each agent has: passed its rows in `docs/acceptance-matrix.md` on staging with real providers, a filled launch gate for its pilot customer, two weeks of pilot use with no open privacy or core-flow defect, and Babatunde's release approval.
