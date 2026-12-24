# Pulse BusinessOS API: endpoint list

**Status: approved by Babatunde on 2026-12-06** (plan Section 3). Builds on spec v4 section 13 and adds the endpoints the spec left out.
Request and response shapes are the Zod schemas in [`packages/shared/schemas.js`](../packages/shared/schemas.js); each row names its schema.
The mock API (`apps/web/src/mocks`) implements every endpoint here, so screens can be built before the real API exists.

## Rules for every endpoint

- Served by `apps/api` under `/api`, on the same site as the web app, so cookies work.
- **Session:** an HTTP-only, `SameSite=Lax`, `Path=/api` cookie (`pulse_session`; `Secure` everywhere but local http). It holds a random token; the database stores only its SHA-256 hash (`auth_sessions`). Sessions end after 30 minutes without a request and after 12 hours in any case; then the API answers 401 and the web app returns to `/login` with "Your session ended".
- **CSRF:** every signed-in request that changes data (POST, PUT, PATCH, DELETE) sends the session's token from `GET /api/auth/csrf` in `X-CSRF-Token`, or gets 403 `csrf_failed`. Writes whose browser `Origin` is another site (or `Sec-Fetch-Site: cross-site`) are also refused with 403 `csrf_failed`, which protects the sign-in steps. Only `POST /api/inquiries` accepts posts from other sites (the client-site widget).
- **Who may call it:** every route declares `visitor` or the signed-in roles (`admin`, `lead_staff`, `owner`, `business_staff`) in its config, and the API refuses to start if one doesn't. A route may also name an `/app` screen (`config.screen`); then only businesses whose plan opens that screen for the caller are reachable, and a caller with none gets 404 (docs/dashboards-plan.md). A suspended user, or staff of a suspended or cancelled tenant, gets 403 `account_suspended` on any request and their sessions end.
- **Business scope:** the server works out which businesses a request may touch from the signed-in user's memberships, or from the widget's site key. It never trusts a business ID from the browser. Where a request names a `businessId` (manual lead, filters), the server checks it is one of the user's businesses and returns 404 if not.
- **Not found, not forbidden:** asking for a lead, note or history entry from another business returns **404**, so the response doesn't reveal that the record exists (acceptance test 7).
- **Errors** follow `errorResponseSchema`: `{ "error": { "code", "message", "fieldErrors?" } }`.

  | Status | code | When |
  |---|---|---|
  | 400 | `bad_request` | Malformed JSON or query |
  | 401 | `sign_in_required` | No session or session expired |
  | 403 | `not_allowed` | Signed in, but the role may not do this (e.g. staff calling `/api/admin/*`) |
  | 404 | `not_found` | Missing, or outside the user's businesses |
  | 409 | `conflict` | Someone else changed the record (stale `version`) |
  | 422 | `invalid` | Validation failed; `fieldErrors` maps field to messages |
  | 429 | `slow_down` | Rate limit |
  | 500 | `server_error` | Unexpected; the client offers retry |

- No personal data in URLs, logs or analytics. Search terms go in the query string only for signed-in staff, over HTTPS, and are never logged.
- Dates are `YYYY-MM-DD`; timestamps are ISO 8601 UTC. Money is integer cents, CAD.

Roles: **V** visitor (no session) · **S** signed-in non-admin: lead staff (Pulse's own business), owners (every business in their account) and business staff (their own businesses) · **A** Pulse admin (all).

## Public

| Method and path | Who | Request | Response | Errors |
|---|---|---|---|---|
| `POST /api/inquiries` | V | `inquiryRequestSchema`: form fields + `idempotencyKey` (UUID per submission) | **201** `inquiryResponseSchema` `{ leadId, reference }` for a new lead. **200** with the same body if the key, or the same email/phone and request within 24 h, was already received (no second lead). | 413 body over 16 KB, 415 not JSON, 422, 429 |
| `POST /api/plan-requests` | V | `planRequestSchema`: plan (live plans only), name, work email, phone?, business name, time zone, note?, consent, `idempotencyKey` | **201** `{ reference: 'PR-000123' }`. **200** with the same reference if the key, or the same email and plan still pending within 24 h, was already received. Creates no account. Logs `plan_request.created` (plan and reference only). | 413, 415, 422 (also a Coming soon plan), 429 |
| `GET /api/widget/config?siteKey=` | V | `widgetConfigQuerySchema` | `widgetConfigSchema` `{ businessName, greeting, state }` | 404 unknown key or domain not allowed |
| `POST /api/chat` | V | `chatRequestSchema` `{ siteKey, sessionId, message }` | `chatResponseSchema` `{ reply, repliesLeft, state: ok \| handoff \| fallback }` | 404, 429 |

Notes:
- **Inquiries:** the hidden spam-trap field `website` must be empty. If it's filled in, the server returns 201 with a dummy reference and creates nothing, so bots get no signal. Rate limit: 5 per IP per 10 minutes. The lead goes to the Pulse sales business with channel `web_form`, status `new`, due the next business day (Monday to Friday, in the business time zone).
- **Chat (Section 8):**
  - **Domain check:** client sites load `/widget.js` (any site may load it). It opens the chat panel in an iframe at `/widget/frame?siteKey=`. That page sends `Content-Security-Policy: frame-ancestors` with the channel's `allowed_domains` (including subdomains, and any port for `localhost`), so browsers refuse to show it elsewhere. A `Referer` from another site gets 404. The panel then calls `/api/widget/config` and `/api/chat` from Pulse's own origin, so the normal Origin check applies.
  - **Counting:** both counts are kept on the server. The first message of a new `sessionId` counts one chat session (`usage_events`, `chat_session`). The monthly cap is the channel's `monthly_limit`, or else the tenant's `chatSessions` allowance. Each AI reply counts against 10 per session (`chat_sessions.replies`, plus an `ai_reply` usage event). The widget keeps `sessionId` in `sessionStorage`, so a refresh continues the same count.
  - **States:** `ok` is an approved FAQ answer. `handoff` (reply null) is used for an unknown question, prices, availability or advice; when `repliesLeft` is 0 it means the 10 replies are used up. `fallback` (reply null) is used when the channel is not on, the tenant is not active, the cap is reached or the answer service failed. For handoff and fallback the widget shows the contact form.
  - **Logs:** `usage.warning` at 80% and `usage.cap_reached`, each once per business per cycle. `chat.fallback` (warning) on a service failure. No message text is stored or logged.
  - **Rate limit:** 30 messages per IP per minute.
- **Plan requests (step 6):** same spam trap (dummy `PR-000000`) and rate limit as inquiries. No CSRF token, like the other visitor forms.
- **Inquiries with `siteKey`:** the chat widget's contact form adds the channel's site key. The lead then goes to that channel's business with channel `chat`, and its staff are alerted. An unknown key gets 404.

## Auth (Section 5; spec 11)

| Method and path | Who | Request | Response | Errors |
|---|---|---|---|---|
| `POST /api/auth/login` | V | `loginSchema` `{ email, password }` | **200** `{ mfaRequired: true }` (an MFA challenge cookie is set); **200** `{ mfaSetup: { secret, uri } }` for an admin or lead staff account without MFA (a setup cookie is set); or **200** `meSchema` | 401 with one generic message for any wrong email or password; 403 `account_suspended` with a support message; 429 |
| `POST /api/auth/mfa` | V (challenge cookie) | `mfaSchema` `{ code }` | **200** `meSchema`; session cookie set | 401, 429 |
| `POST /api/auth/mfa/setup` | V (setup cookie) | `mfaSchema` `{ code }` | **200** `meSchema`: MFA is on and the person is signed in; logs `user.mfa_enabled` | 401 (timed out), 422 (wrong code, may retry), 429 |
| `POST /api/auth/mfa/enroll` | S A | none | **200** `{ secret, uri }` and a setup cookie | 409 (already on), 429 |
| `POST /api/auth/mfa/enroll/confirm` | S A | `mfaSchema` `{ code }` | **200** `{ mfaEnabled: true }` | 401, 422, 429 |
| `POST /api/auth/logout` | S A | none | **204**; cookie cleared | none |
| `POST /api/auth/reset` | V | `resetRequestSchema` `{ email }` | **202** always, whether or not the email exists | 429 |
| `GET /api/me` | S A | none | `meSchema`: user, `home` (`/admin`, `/leads` or `/app`), tenant (null for admin and lead staff), businesses the user can see with their plan and screens, and `screens` across them | 401 (expired: the client returns to `/login`) |
| `GET /api/profile` | S A | none | The signed-in person only: name, email, role, status, `mfaEnabled`, `notifyEmail`, `createdAt`, `lastSignInAt`, `leads: { owned, booked }`, `activity` (their last 6 actions) | 401 |
| `PATCH /api/profile` | S A | `profileUpdateSchema`: `name`, `notifyEmail` (either) | As `GET`. Email and role cannot be changed here. | 401, 403 (CSRF), 422 |
| `GET /api/auth/csrf` | S A | none | `{ token }` | 401 |

Supabase Auth handles passwords, MFA and reset links behind these endpoints. The browser never talks to Supabase directly.

- **Auth providers** (`apps/api/src/auth/providers.js`): Supabase when `SUPABASE_URL` and `SUPABASE_ANON_KEY` are set. Otherwise a **dev provider** for local work and tests: every seeded user's password is `demo`, and `admin@pulse.test` and `both@harbour.test` must also enter a code from the shared demo secret in `packages/db/src/seed-data.js` (any authenticator app). The API refuses to start with the dev provider when `NODE_ENV=production` or `DATABASE_URL` is set. The Supabase provider is written but untested until Pulse creates the project.
- **Login:** one form for every role; the server picks the home from the role. Any wrong email or password gets the same 401 message. `account_suspended` and the MFA setup step are only revealed after a correct password. The setup secret is sent once and never logged. MFA is required for admins and lead staff, and used by owners and business staff who have set it up. A new session token is issued on every sign-in.
- **MFA:** the challenge cookie (`pulse_mfa`) lasts 5 minutes and allows 5 wrong codes; after that the user starts again from the password.
- **Rate limits:** 10 per IP per 15 minutes on each of login, MFA and reset.

## Leads (Section 6; spec 8, 11)

| Method and path | Who | Request | Response | Errors |
|---|---|---|---|---|
| `GET /api/leads` | S A | `leadListQuerySchema`: `tab` (all \| overdue \| mine), `status`, `owner` (me \| none \| id), `channel`, `overdue`, `businessId`, `q` (search over ref, contact name, email, phone, request), `page`, `pageSize` (default 25, max 100) | `leadListResponseSchema` `{ items, total, page, pageSize, counts }`. Overdue first, then by due date, then newest. `counts` feeds the summary tiles (New, Follow-up due, Overdue, Booked). | 400, 401 |
| `POST /api/leads` | S A | `manualLeadSchema`; `source` is `manual` (default) or `whatsapp` (a WhatsApp chat logged by hand, Section 10) and becomes the channel | **201** `leadSchema` | 404 business not in scope, 422 |
| `GET /api/leads/export` | S A | Same filters as the list, without paging | **200** `text/csv` file `leads-YYYY-MM-DD.csv`, only the leads the user may see. Columns: ref, business, channel, created, contact name, email, phone, request, owner, status, next action, due date, overdue. | 401 |
| `GET /api/leads/:id` | S A | none | `leadSchema` | 404 |
| `PATCH /api/leads/:id` | S A | `leadPatchSchema`: `version` plus any of ownerId, status, nextAction, dueDate, contact, request | **200** updated `leadSchema` with `version + 1` | 404; 409 with the current lead in `error.current`; 422 (includes "due date required unless Booked or Closed", checked on the merged values) |
| `GET /api/leads/:id/notes` | S A | none | `noteSchema[]`, oldest first | 404 |
| `POST /api/leads/:id/notes` | S A | `noteCreateSchema` `{ body }` | **201** `noteSchema` | 404, 422 |
| `GET /api/leads/:id/history` | S A | none | `activityEntrySchema[]` for this lead, oldest first | 404 |

Rules:
- **Owner:** the new `ownerId` must be an active member of the lead's business. Assigning an owner logs `lead.assigned` and sends that person a notification (not when people assign themselves).
- **Overdue** is worked out on every read: the due date is before today in the business's time zone and the status is not Booked or Closed.
- **People to assign** (added in Section 6, approved with the Section 6 plan):

  | Method and path | Who | Request | Response | Errors |
  |---|---|---|---|---|
  | `GET /api/members` | S A | none | `[{ id, name, businessIds }]`: active people in the user's businesses, sorted by name. `businessIds` lists only businesses the caller can see. | 401 |

- **Notifications** (Section 6): assigning an owner, and every new landing-page inquiry (to the receiving business's staff), writes a row to `notifications` in the same transaction as the change. The API sends pending rows right after the change and every 30 seconds, retries a failed send after 1 and then 5 minutes, and gives up after 3 attempts. Each failure is logged as `notification.failed` (`warning` while it will retry, `error` when it gives up) and a later success as `notification.retried`, for the admin Activity page. **No email provider is chosen yet:** the dev sender marks alerts sent without sending anything.
- **Contact and request corrections** log `lead.corrected` with the changed field names only.
- **Status changes** log `lead.status_changed` with from and to. Booked is set only by a person; nothing books automatically.
- **Admins** see every business's leads.

## Tenant and usage (Sections 6-7; spec 11, 12)

| Method and path | Who | Request | Response | Errors |
|---|---|---|---|---|
| `GET /api/tenant` | S | none | `tenantSummarySchema`: the user's tenant with its businesses and channels; no billing fields | 401, 404 (admin has no tenant) |
| `GET /api/usage` | S A | `usageQuerySchema` `{ cycle: current \| previous \| YYYY-MM-DD, businessId?, tenantId? (admins only), format: json \| csv }` | `usageResponseSchema` `{ cycle, rows }` (each row has `tenantId`), or `text/csv` when `format=csv`. Staff see their own businesses; admins see all, one account with `tenantId`, or one business with `businessId`. | 400, 404 (also `tenantId` from anyone but an admin) |

Usage rows show used against each business's allowance for that billing cycle. Nothing rolls over between cycles. A date picks the cycle that contains it. The cycle follows the tenant's billing day, and an event counts on the date it happened in the business's own time zone, so a cycle resets at local midnight. The limit is the channel's monthly cap when set, else the account's agreed allowance, else the plan's allowance (`null` when none includes it). The CSV is named `usage-<cycle start>.csv`.

## Business dashboard (step 3, `docs/dashboards-plan.md`). Owners (O) and business staff (B)

Each route names its `/app` screen. The server keeps only the businesses whose plan (and role) open
that screen; when none are left the answer is 404, the same as another tenant's business. Admins and
lead staff get 403.

| Method and path | Who | Request | Response | Errors |
|---|---|---|---|---|
| `GET /api/app/overview` | O B | none | `{ counts: { new, followUpDue, overdue, booked }, businesses: [usage row + planName, agents] }` | 404 |
| `GET /api/app/calls` | O B, phone plans | `businessId?`, `page` | `{ items: [{ startedAt, caller, summary, outcome, minutes, leadId, leadRef }], total, page, pageSize: 25, usage }` | 404 |
| `GET /api/app/chat-widget` | O, web chat plans | none | `{ items: [{ state, greeting, faqs, fallback, siteKey, allowedDomains, sessionsUsed, sessionsLimit }] }` | 404 |
| `GET /api/app/businesses` | O | none | `{ items, plans (live only), requests (new businesses) }` | 404 |
| `GET /api/app/businesses/:id` | O | none | profile, hours, `faqLimit`, live `faqs`, `requests` | 404 |
| `PATCH /api/app/businesses/:id` | O | `businessHoursPatchSchema` `{ hours?, timeZone? }` | 204 | 404, 422 |
| `POST /api/app/change-requests` | O | `changeRequestCreateSchema`: `new_business`, `routing`, `faqs`, `plan_change` or `cancellation` | 201 with the request | 404, 409 (one like it is pending), 422 (plan not live, same plan, too many FAQs) |
| `GET /api/app/agents` | O B | none | `{ items: [{ businessName, planName, agents: [{ key, label, state, guide }] }], comingSoon }` | 404 |
| `GET /api/app/billing` | O | none | `{ account: { setupFeeReceived, invoiceStatus }, items (plan, version, price, cycle), plans, requests }` | 404 |
| `GET /api/app/team` | O | none | `{ members }` (removed people left out) | 404 |
| `POST /api/app/team` | O | `teamInviteSchema` `{ name, email, businessIds }` | 201 with the member (business staff) | 404, 409 (email taken), 422 |
| `DELETE /api/app/team/:id` | O | none | 204; status `removed`, memberships deleted, sessions ended | 404 (not business staff of this tenant, or self) |
| `GET /api/app/setup` | O, account setting up | none | `{ accountName, submittedAt (pending activation or null), businesses: [{ id, name, timeZone, hours, callbackInbox, fallbackDestination, planCode, planName, faqLimit }] }` | 404 (account not `onboarding`) |
| `POST /api/app/activation` | O, account setting up | `activationRequestSchema` `{ businesses: [{ businessId, timeZone, hours, callbackInbox, fallbackDestination, faqs (1 to the plan's limit) }] }` | 201 `{ id, kind: 'activation', status, createdAt }`. Saves hours, time zone and routing; the FAQs wait in the request | 404, 409 (already sent), 422 (a business missing, too many FAQs) |
| `GET /api/app/settings`, `PATCH /api/app/settings` | O B | `appSettingsSchema` `{ notifyEmail }` | `{ notifyEmail, email }` | 422 |

The activity log records `business.updated`, `change_request.created` (kind only), `team.invited` and
`team.removed`, with no FAQ text or contact details.

An account that is still setting up (`onboarding`, step 6) can sign in, but its owner and staff get
no `/app` screens: every route above answers 404 except the two setup routes.

## Admin (Section 7; spec 12). Admin role only: staff get 403

| Method and path | Request | Response | Errors |
|---|---|---|---|
| `GET /api/admin/tenants?q=` | Search by name | `tenantListItemSchema[]`: name, plan, status, channels, usage warning | none |
| `POST /api/admin/tenants` | `tenantCreateSchema`: account name, plan code and version, setup fee, monthly rate, allowances, private-exception flag, activation date, billing day, businesses | **201** `tenantSchema`. Each business starts with a web form channel that is on. Logs `tenant.created`. | 422 (also when the plan code and version aren't in `plans`) |
| `GET /api/admin/tenants/:id` | none | `tenantSchema` with businesses and channels, plus `setupFeeReceived`, `invoiceStatus` and `internal` | 404 |
| `POST /api/admin/tenants/:id/status` | `tenantStatusChangeSchema` `{ action: activate \| suspend \| cancel, reason? }` | **200** `tenantSchema`. Lead history is kept. Suspending stops sign-in for that tenant's staff and turns channels that are on to fallback. Cancelling also stops sign-in and turns every channel off. Activating leaves channels as they are. Logs `tenant.suspended`/`tenant.cancelled` (warning) or `tenant.activated`. | 404, 409 (already in that state; an account setting up can only be cancelled), 422 |
| `PATCH /api/admin/businesses/:id` | `businessProfileSchema` `{ name?, timeZone?, hours? }` | **200** `businessSchema` | 404, 422 |
| `PUT /api/admin/businesses/:id/faqs` | `faqSetSchema` `{ approverName, items[≤25] }` | **201** `{ version, approverName, approvedAt, items }`: a new version, the old one kept | 404, 422 |
| `GET /api/admin/businesses/:id/faqs` | none | Live FAQ set plus a list of earlier versions | 404 |
| `PATCH /api/admin/businesses/:id/routing` | `routingSchema` `{ callbackInbox, fallbackDestination }` | **200** `businessSchema`; logs `routing.changed` | 404, 422 |
| `PATCH /api/admin/channels/:id` | `channelUpdateSchema` `{ state?, monthlyLimit? }` | **200** `channelSchema`; logs `channel.state_changed` (a warning when turned off) | 404, 422 |
| `GET /api/admin/activity?level=&tenantId=&page=` | Filters | `activityListResponseSchema` `{ items: activityEntrySchema[], total, page, pageSize: 50 }`, newest first | 400 |

### Admin panel (step 4, `apps/api/src/routes/adminPanel.js`). Admin role only

| Method and path | Request | Response | Errors |
|---|---|---|---|
| `GET /api/admin/overview` | none | `{ accounts: { active, onboarding, suspended, cancelled }, activeBusinesses, usageWarnings (rows at 80% or more), failedDeliveries, recentWarnings (5), pendingApprovals (change requests and plan requests), revenue, leads: { thisMonth, lastMonth, bookedThisMonth, bookedLastMonth, open, overdue, byStatus, byChannel } (this month by the Toronto calendar), followUps: { today, start, items } (open leads due this week, Sunday to Saturday, at most 100) }` | none |
| `GET /api/admin/tenants/:id/access` | none | `{ businesses: [{ plan, version, screens: [{ key, label, inPlan, closable, open }], agents }], owners, plans (newest live versions) }` | 404 (also Deskavo's own account) |
| `PATCH /api/admin/businesses/:id/subscription` | `subscriptionUpdateSchema` `{ planCode?, closedScreens? }` | **200** the access view. A plan change moves to the newest version, adds the plan's channels switched off and logs `subscription.plan_changed`; closing screens logs `subscription.screens_changed` | 404, 422 (plan not live or the same; a screen that can't be closed) |
| `PATCH /api/admin/tenants/:id/billing` | `billingStatusSchema` `{ setupFeeReceived?, invoiceStatus? }` | **200** `{ setupFeeReceived, invoiceStatus }`; logs `billing.updated` (a warning when overdue) | 404, 422 |
| `GET /api/admin/change-requests?status=pending\|decided\|all` | none | `{ items }` with account, business, who asked, who decided, note; waiting first, at most 200 | 400 |
| `POST /api/admin/change-requests/:id/decision` | `changeRequestDecisionSchema` `{ decision: approve \| reject, note? }` | **200** the request. Approving applies it: routing, a new FAQ version (the admin as approver), a plan change, a cancellation (channels off, `business.cancelled`) or a new business; an `activation` publishes each business's FAQs, sets its activation date to today, switches its channels on and makes the account active (`tenant.activated`); logs `change_request.approved` or `.rejected` | 404, 409 (already decided), 422 (the plan is no longer live; the account is no longer setting up) |
| `GET /api/admin/plan-requests?status=pending\|decided\|all` | none | `{ items: [{ ref, planCode, name, email, phone, businessName, timeZone, note, status, createdAt, tenantId, decidedBy, decidedAt, decisionNote }] }`; waiting first, at most 200 | 400 |
| `POST /api/admin/plan-requests/:id/decision` | `planRequestDecisionSchema`: `{ decision: 'reject', note? }` or `{ decision: 'approve', planCode, businessName, timeZone, ownerName, ownerEmail, billingDay, note? }` | **200** the request. Approving creates the account (`onboarding`, rate and setup fee from the plan's newest version, no agreed allowance), its business and subscription, the plan's channels switched off and the owner; the invite email is simulated. Logs `plan_request.approved`, `tenant.created`, `user.created` (or `plan_request.rejected`) | 404, 409 (already decided), 422 (owner email taken, plan not live) |
| `GET /api/admin/plans` | none | `{ items: [{ code, name, comingSoon, agents, versions (newest first, with businesses on each) }] }` | none |
| `POST /api/admin/plans/:code/versions` | `planVersionCreateSchema` `{ monthlyCents, setupCents, limitsText, allowances }` | **201** the plan; version `YYYY-MM-vN`; logs `plan.version_created` | 404, 422 |
| `GET /api/admin/users?q=&role=` | none | `{ items: [{ name, email, role, status, tenantName, mfaEnabled, lastSignInAt }] }` (removed people left out) | 400 |
| `POST /api/admin/users` | `adminUserCreateSchema` `{ name, email, role: admin \| lead_staff \| owner, tenantId (owners) }` | **201** the user; lead staff join Deskavo's own businesses; invite email simulated; logs `user.created` | 409 (email taken), 422 (owner needs an active subscriber account) |
| `PATCH /api/admin/users/:id` | `adminUserPatchSchema` `{ role?, status? }` | **200** the user; signed out at once; logs `user.role_changed`, `user.suspended` or `user.activated` | 404, 422 (role outside its group; your own account) |
| `POST /api/admin/users/:id/reset-mfa` | none | **200** the user, two-step off and signed out; logs `user.mfa_reset` (warning) | 404, 422 (your own account) |

- The UI confirms routing changes, channel switches and suspensions before sending them (ConfirmDialog). The server logs each one.
- A new location, routing rule or integration that isn't simply an edit is recorded as a change request (`change_request.created` in the activity log), not switched on silently.
- No endpoint returns or accepts card details or secret values.

## Internal (not called by the browser)

| Path | Caller | Purpose |
|---|---|---|
| `POST /api/voice/events` | Phone provider adapter (simulated in `apps/voice` until a provider is approved) | Section 9. Body `voiceEventSchema` (`call.started`, `call.input`, `call.ended`, `session.failed`, `usage.reported`), signed with `x-pulse-voice-signature: t=…,v1=HMAC-SHA256(VOICE_WEBHOOK_SECRET, "t.body")`; older than 5 minutes is refused (401). Answers `voiceResponseSchema`: what the caller hears next (`say`, `gather`, `voicemail`, `hangup`) and `aiSecondsLeft`. A repeated event id gets the first answer with `duplicate: true` and changes nothing; unknown call 404; 503 when no secret is set. Metering happens here (one `voice_minutes` event per call), so the planned `POST /api/internal/usage-events` was not needed. |

## What changed from spec section 13

- **Added:** all auth endpoints, `/api/me`, the CSRF token, single lead, notes, history, manual lead, CSV export, `/api/tenant`, the admin read and status endpoints, profile, FAQ and routing edits, channel updates, the activity log, and internal usage events.
- **`GET /api/leads`** also returns `counts` for the summary tiles, and accepts `tab`, `q` and `businessId`.
- **`PATCH /api/leads/:id`** can also correct contact and request. Corrections are logged.
- **`/api/admin/tenants`:** "Create, update, suspend" is split into explicit routes.
