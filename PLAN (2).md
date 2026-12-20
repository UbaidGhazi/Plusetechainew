# Pulse BusinessOS build plan

Source: docs/frontend-spec.pdf (v4) and docs/handoff.pdf. If they conflict, the handoff wins.
Build one section at a time. Do not start the next until "Done when" is true. Tick boxes as you go.

How to use with Claude Code (plan mode first, /clear between sections):

    Read @PLAN.md section N and the spec sections it names. Plan only that section.
    After I approve, build it, run the checks and show the output.

## Section 0: Before coding
- [ ] Stack, palette and package wording approved by Babatunde
- [ ] Permission to use the handoff in Claude Code
- [ ] Answered: landing page in GoHighLevel? Chat widget in December?
- [ ] Logo and details of the two voice businesses requested
- [ ] CLAUDE.md in the project root; handoff and .env ignored by Git

**Done when:** questions are sent and stack approval is received.

## Section 1: Project setup (spec 3)
- [x] Monorepo: apps/web, apps/widget, apps/api, apps/voice, packages/shared, packages/db
- [x] React + Vite + JavaScript (JSX, no TypeScript), React Router, TanStack Query, Tailwind v4
- [x] Fastify API with health check and local dev proxy
- [x] Lint, Vitest, Playwright, .env.example, README
- [x] All routes with placeholder pages, layouts and Not found page
- [ ] Staging deploy, only if hosting is approved (skipped: hosting not approved yet)

**Done when:** install, lint, test and build pass.

## Section 2: Design system (spec 4, 5, 17)
- [x] Import pulse-theme-v2.css; fonts
- [x] Button, Field, DataTable, StatusBadge, UsageMeter
- [x] ConfirmDialog, Toast, EmptyState, ErrorState, Skeleton
- [x] Dev-only /styleguide page

**Done when:** every state works at 360 px, by keyboard and with reduced motion.

## Section 3: Data and API base (spec 13, 14)
- [x] Zod schemas in packages/shared
- [x] Tables: tenants, businesses, users, plans, channels, leads, notes, usage events, activity log
- [x] Migrations and synthetic data for two businesses
- [x] Define missing endpoints: auth and current user; single lead, notes and history;
      lead search and CSV export; manual lead; tenant read; profile, FAQ and routing edits; activity log
- [x] Mock API for building screens early

**Done when:** schema and endpoint list are approved and seed data loads. (Approved by Babatunde 2026-12-06.)

## Section 4: Landing page and inquiry form (spec 6, 9)
- [x] Navbar, hero, 8 package cards, usage limits, how it works, form, footer
- [x] Prices from one versioned config file
- [x] POST /api/inquiries: validation, spam trap, rate limit, idempotency key
- [x] Sending, success, duplicate and error states
- [x] Hidden from search engines on staging

**Done when:** one submit makes one lead, a repeat makes none, and the C$50 offer appears nowhere.

## Section 5: Sign-in and roles (spec 2, 7, 11)
- [x] Login, MFA, reset link, sign-out, expired and suspended states
- [x] HTTP-only cookies and CSRF protection
- [x] Server permission checks for visitor, staff and admin
- [x] Dashboard shell: top bar, sidebar, mobile drawer, footer

**Done when:** permission tests pass and one business cannot see another's data.

## Section 6: Lead tracker (spec 8, 11)
- [x] Summary tiles, tabs, filters, search, pagination
- [x] Lead detail: owner, status, next action, due date, notes, history
- [x] Overdue first; owner notification (sent by a dev sender until an email provider is approved); manual lead
- [x] CSV export; conflict message for stale edits

**Done when:** spec acceptance tests 1, 3 and 7 pass.

## Section 7: Admin and usage (spec 11, 12)
- [x] Tenant list and create tenant
- [x] Tabs: Profile, Routing, Channels, Usage, Account
- [x] Separate channel switches with confirmation
- [x] /app/usage: meters, 80% warning, cap, cycles, export
- [x] /admin/activity

**Done when:** tests 8 and 9 pass; no rollover and cycle reset are tested.

## Section 8: Chat widget (spec 7, 10), if confirmed
- [x] Loader script, iframe, domain check
- [x] Up to 25 approved FAQs; AI label; handoff
- [x] 10 replies per session and monthly cap, counted on the server
- [x] Contact form on limit or failure
- [x] /demo/client-site test page

**Done when:** tests 4, 5 and 6 pass.

## Section 9: Phone receptionist (handoff pages 4-6)
- [x] Menu: business A, business B, unclear selection
- [x] Separate FAQs, hours, callback inbox and usage
- [x] 100 minutes each, alert at 80, voicemail fallback at cap
- [x] Duplicate events, concurrent calls, provider outage, cycle reset
- [x] Simulated provider first; real number only after approval (simulated built; no real number yet)

**Done when:** every test on handoff page 5 passes in simulation, then on approved staging. (Simulation passes; staging waits for hosting and provider approval.)

## Section 10: WhatsApp setup (handoff page 3), manual work
- [ ] Profile, hours, welcome and away messages
- [ ] 8 saved replies, labels, lead tracker steps
- [ ] Click-to-chat link and QR code
- [ ] 30-minute walkthrough and one revision

**Done when:** the checks on handoff page 3 pass from a test phone. (Prepared: setup pack in docs/whatsapp, link and QR script, WhatsApp lead source. The work on the client's phone is still to do.)

## Section 11: Testing and handoff (spec 15, handoff page 13)
- [x] All 10 acceptance tests; keyboard and mobile pass (automated locally; staging pending)
- [x] Admin guide, incident runbook, rollback and data export steps
- [x] Service list, variable names without values, known issues, demo recording (video needs narration)
- [x] Pre-render landing page before public launch (npm run prerender; run on the launch build)

**Done when:** Babatunde reviews the evidence and signs off.

## Section 12: WhatsApp agent (approved 17 Dec 2026, test build)
A new agent (its own code, not the website chat's) that answers customers on a business's WhatsApp number from its approved FAQs, in English or French, by text or voice note, and collects and updates leads in the existing lead tracker. Baileys links the number (unofficial: ban risk, test numbers and an allowlist only until a pilot is approved). LangGraph runs the agent; Gemini only with approval, a rules-only fallback otherwise.
- [x] 1. Gateway (apps/whatsapp): Baileys link per number, QR, reconnect, allowlist, batching, per-chat queue, signed events, simulator
- [x] 2. Data: whatsapp channel kind, conversations, messages, events; usage kind for conversations
- [x] 3. API events: signature, duplicates, business and plan lookup, conversation limits, lead create and update
- [x] 4. Knowledge: FAQ search across English and French
- [x] 5. Agent graph (LangGraph): understand, route, retrieve, compose, verify, save
- [x] 6. Voice notes: English and French, audio deleted after transcription
- [x] 7. Handoff: staff alerts, staff take-over pauses the agent
- [x] 8. Admin: register a business, plan, WhatsApp overview, usage
- [x] 9. Owner: link WhatsApp by QR in the dashboard, status, settings
- [ ] 10. Staff: WhatsApp conversation on the lead page, reply from the dashboard, take over
- [ ] 11. Tests: the 12 agent tests in the simulator, permissions, dashboard flows
- [ ] 12. Live test on a spare number with two test phones

**Done when:** the 12 agent tests pass in the simulator and on the test number, and every WhatsApp lead shows and updates in the lead tracker.

## Section 13: Live AI voice agent (P0 directive 15 Dec 2026, due 22 Dec)
Plan: `docs/voice-agent-plan.md`. Waits for the C$100 spend approval and company vendor accounts.
Updated plan (19 Dec): `docs/ai-receptionist-plan.md`: Deskavo's own receptionist, Deepgram Voice Agent + Gemini for the conversation, a LangGraph action graph for every action, AWS instead of Render. Its 10 build steps replace the steps below.
- [ ] 1. Render deploy of API + voice engine; Twilio number; first live call (AC-01)
- [ ] 2. Live loop: Deepgram speech-to-text → API → Gemini answer → Aura-2 voice (AC-02, AC-03)
- [ ] 3. Interruptions, sentence streaming, latency under 1.5 s (AC-04)
- [ ] 4. Failure fallbacks: speech, voice, AI, API and engine down (AC-10)
- [ ] 5. Avivo sample clinic: departments, services, hours, after-hours (AC-05, AC-14)
- [ ] 6. Urgent medical calls and no clinical advice (AC-09)
- [ ] 7. Callback, appointment and reschedule tasks; missed-call recovery; no duplicates (AC-06, AC-07, AC-15)
- [ ] 8. Transfer to a person and escalation (AC-08)
- [ ] 9. Call duration and cost report (AC-11)
- [ ] 10. Management access, company repo, docs (AC-12, AC-13)
- [ ] 11. Live run of all 15 criteria and acceptance report

**Done when:** management calls the number and every acceptance criterion passes live, with evidence in `docs/acceptance-matrix.md`.

## Order notes
- Sections 0-3 come first. Sections 9 and 10 can run alongside 4-8.
- Handoff expects staging of voice and website intake in Dec 14-18.
- If time runs short, tell Babatunde early. Never cut permissions, limits or tests.
