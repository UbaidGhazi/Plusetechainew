# Pulse BusinessOS data model

**Status: approved by Babatunde on 2026-12-06** (plan Section 3). The source of truth is [`packages/db/migrations/001_init.sql`](../packages/db/migrations/001_init.sql).
It's plain Postgres: PGlite in local dev and tests, Supabase Postgres on staging and live.

## Shape

```
plans ──< tenants ──< businesses ──< leads ──< notes
                          │  │  │          └── activity_log (history)
                          │  │  └──< channels
                          │  └──< faq_sets ──< faqs
                          └──< memberships >── users
                          └──< usage_events
```

- A **tenant** is a customer account: what Pulse bills, on one plan version.
- A **business** is a brand or location inside a tenant. Leads, channels, FAQs, routing and usage all belong to a business.
- **Memberships** link staff users to the businesses they can see. Every lead query is filtered by them. Admins have no memberships and see everything.

## Decisions to confirm

1. **Staff access is per business, not per tenant.** The spec says staff "view and edit own business leads". A staff user with memberships in both of a tenant's businesses sees both; one with a single membership sees only that one.
2. **Landing page inquiries go to a Pulse-owned tenant** ("Pulse Tech AI", business "Pulse Tech AI Sales"), so they flow into the same lead tracker.
3. **The two voice businesses are seeded as one tenant** ("Harbour Group") with Business A and Business B sharing one number with a menu, as in handoff pages 4-6. A separate tenant ("Maple Grove Realty") lets tests check that one tenant can't see another's data. Babatunde to confirm which industries they're in, and whether they belong to one customer.

## Tables

| Table | Purpose | Key rules |
|---|---|---|
| `plans` | The 8 packages from `packages/shared/plans.js`, plus versions an admin publishes (`created_at`, migration `009`) | Primary key `(code, version)`; a price change is a new version; the newest is used for plan changes |
| `tenants` | Customer account: status, plan and version, setup fee, monthly rate, allowances, private-exception flag, activation date, billing day, setup fee received and latest invoice status (`not_sent` / `sent` / `paid` / `overdue`, migration `008`) | Status `active` / `suspended` / `cancelled` / `onboarding` (setting up, migration `010`); billing day 1-28; no card data |
| `businesses` | Name, time zone, hours, callback inbox, fallback destination | Time zone decides "today" for overdue checks |
| `subscriptions` | One per subscriber business (migration `007`): plan code and version, activation date, billing day, screens an admin closed | The plan decides the `/app` screens (`screensFor` in `packages/shared/access.js`); Pulse's own business (`tenants.internal`) has none |
| `change_requests` | Owner requests to Deskavo (migration `008`): tenant, business (null for a new business), kind (`new_business` / `routing` / `faqs` / `plan_change` / `cancellation` / `activation`, migration `010`), details, status (`pending` / `approved` / `rejected` / `withdrawn`), who asked, who decided and when, and the admin's note (`decision_note`, migration `009`) | One pending request per kind and business (checked by the API); nothing changes until an admin approves |
| `plan_requests` | A visitor's plan request from `/signup` (migration `010`): reference `PR-000001`, plan, contact name, email and phone, business name, time zone, note, status (`pending` / `approved` / `rejected`), idempotency key, the account created (`tenant_id`), who decided and when, and the admin's note | No account exists until an admin approves; contact details are not copied to the activity log |
| `users` | Email, name, role (`admin` / `lead_staff` / `owner` / `business_staff`, migration `007`), tenant, status (`removed` added in `008`), lead email alerts `notify_email` (`008`), `auth_user_id` (Supabase), `mfa_enabled` (`009`) | No passwords stored; email unique and lowercase; owners and business staff must have a tenant, admins and lead staff must not |
| `memberships` | User ↔ business | Primary key `(user_id, business_id)` |
| `notifications` | Alerts to staff (migration `003`, Section 6): recipient, kind (`lead.assigned`, `lead.new`), lead, business, status (`pending` / `sent` / `failed`), attempts, next attempt, short error code | No message text or addresses stored; built from the lead when sent |
| `auth_sessions` | Sign-in sessions, MFA challenges and MFA setup (`mfa_setup`, migration `009`) (migration `002`, Section 5): SHA-256 of the cookie token, user, CSRF token, provider state, wrong-code count, last seen, expiry | Never the token itself; no passwords or MFA secrets |
| `channels` | One row per business and kind (`voice`, `web_chat`, `form`) | State `on` / `off` / `fallback`, switched independently; web chat `site_key` is public and unique, with `allowed_domains` |
| `faq_sets`, `faqs` | Versioned approved answers, with approver name and date | Highest version is live; at most 25 per set (position 1-25) |
| `leads` | Spec 13 lead, plus `ref` (`PL-001001`) and `idempotency_key`; channel `phone`, `web_form`, `chat`, `manual` or `whatsapp` (migration `006`) | Email or phone required; 5 statuses; next action ≤ 200; **due date required unless Booked or Closed**; `version` for 409 conflicts; unique `idempotency_key` = one lead per submission |
| `notes` | Lead notes | Add-only (a trigger blocks edits); ≤ 2,000 characters |
| `usage_events` | Voice minutes, chat sessions, AI replies | Unique `provider_event_id`, so duplicate webhooks count once |
| `chat_sessions` | Chat widget sessions (migration `004`, Section 8): session id from the widget, channel, business, AI replies used, start time | At most 10 replies (raised only with a conditional update, so parallel messages can't pass it); no message text stored |
| `voice_calls` | Phone receptionist calls (migration `005`, Section 9): provider call id, number called, chosen business and channel (null until the caller picks one), state, menu and number attempts, AI session start/end, reserved seconds, metered and provider-reported seconds, outcome, lead | Caller details sit in `capture` only while being collected and are cleared when the lead is saved or the caller hangs up; no audio or transcripts |
| `voice_events` | Every signed voice provider event by its stable id, with the answer given | Primary key on the id, so a repeated event changes nothing |
| `activity_log` | Lead history and admin activity: changes, warnings, fallbacks, failed deliveries, retries | Add-only; contact corrections store field names, not values |

### Calculated, not stored

- **Overdue:** `due_date < today in the business's time zone` and status not Booked or Closed. Never stored, so it can't go stale. Overdue leads sort first.
- **Billing cycle:** from the tenant's `billing_day`, e.g. day 15 means the 15th to the 14th. Usage is summed per cycle, counting each event on its date in the business's time zone; nothing rolls over. Helpers: `cycleFor` and `previousCycle` in `packages/shared/dates.js`.
- **Usage warning:** used ≥ 80% of the allowance; capped at 100%.

## Privacy (spec 14)

- **What's collected:** only contact details (name, email, phone), the request, and follow-up notes. No payment data, documents or secrets.
- **Personal data stays out of** URLs, logs and analytics, and out of `activity_log.details` for contact fields.
- **Export:** customers can export their leads (`GET /api/leads/export`).
- **Before live data:** retention and deletion periods must be agreed and documented. Until then, synthetic data only (`npm run db:seed`).

## Seed data (`packages/db/src/seed-data.js`)

Synthetic and deterministic, with dates relative to today:

| Tenant | Businesses | Staff | Leads | Usage |
|---|---|---|---|---|
| Pulse Tech AI (sales, internal) | Pulse Tech AI Sales | Sam Sales (lead staff) | 8 | none |
| Harbour Group | Business A, Business B (shared voice number; B's web form is off) | Omar Diaz (owner, A + B); Hana Lee (staff, A), Priya Shah (staff, B) | 30 + 25 | A: 84 of 100 min (warning); B: 41 of 100 |
| Maple Grove Realty | Maple Grove Realty (web chat + form) | Mia Tran (owner); Leo Gray (staff, suspended) | 30 | 165 of 200 chats (warning); previous cycle capped at 200 |

Plus one admin (Ava Admin). Sign-in emails use the reserved `.test` domain. Every non-done business always has overdue leads, and the activity log includes warnings, a fallback, a failed delivery with a retry, a channel turned off, and FAQ versions.

## Commands

```powershell
npm run db:migrate
npm run db:seed
npm run db:reset
```

They use `DATABASE_URL` when it's set; otherwise a local PGlite database in `.data/pglite`, which Git ignores. `db:reset` refuses to run against `DATABASE_URL`.
