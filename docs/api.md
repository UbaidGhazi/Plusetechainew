# Pulse BusinessOS API: endpoint list

**Status: approved by Babatunde on 2026-12-06** (plan Section 3). Builds on spec v4 section 13 and adds the endpoints the spec left out.
Request and response shapes are the Zod schemas in [`packages/shared/schemas.js`](../packages/shared/schemas.js); each row names its schema.
The mock API (`apps/web/src/mocks`) implements every endpoint here, so screens can be built before the real API exists.

## Rules for every endpoint

- Served by `apps/api` under `/api`, on the same site as the web app, so cookies work.
- **Session:** an HTTP-only, `SameSite=Lax`, `Path=/api` cookie (`pulse_session`; `Secure` everywhere but local http). It holds a random token; the database stores only its SHA-256 hash (`auth_sessions`). Sessions end after 30 minutes without a request and after 12 hours in any case; then the API answers 401 and the web app returns to `/login` with "Your session ended".
- **CSRF:** every signed-in request that changes data (POST, PUT, PATCH, DELETE) sends the session's token from `GET /api/auth/csrf` in `X-CSRF-Token`, or gets 403 `csrf_failed`. Writes whose browser `Origin` is another site (or `Sec-Fetch-Site: cross-site`) are also refused with 403 `csrf_failed`, which protects the sign-in steps. Only `POST /api/inquiries` accepts posts from other sites (the client-site widget).
- **Who may call it:** every route declares `visitor`, `staff` and/or `admin` in its config, and the API refuses to start if one doesn't. A suspended user, or staff of a suspended or cancelled tenant, gets 403 `account_suspended` on any request and their sessions end.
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

Roles: **V** visitor (no session) · **S** staff (own businesses) · **A** Pulse admin (all).

## Public

| Method and path | Who | Request | Response | Errors |
|---|---|---|---|---|
| `POST /api/inquiries` | V | `inquiryRequestSchema`: form fields + `idempotencyKey` (UUID per submission) | **201** `inquiryResponseSchema` `{ leadId, reference }` for a new lead. **200** with the same body if the key, or the same email/phone and request within 24 h, was already received (no second lead). | 413 body over 16 KB, 415 not JSON, 422, 429 |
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
- **Inquiries with `siteKey`:** the chat widget's contact form adds the channel's site key. The lead then goes to that channel's business with channel `chat`, and its staff are alerted. An unknown key gets 404.

## Auth (Section 5; spec 11)

| Method and path | Who | Request | Response | Errors |
|---|---|---|---|---|
| `POST /api/auth/login` | V | `loginSchema` `{ email, password }` | **200** `{ mfaRequired: true }` (an MFA challenge cookie is set), or **200** `meSchema` when MFA isn't enrolled | 401 with one generic message for any wrong email or password; 403 `account_suspended` with a support message; 429 |
| `POST /api/auth/mfa` | V (challenge cookie) | `mfaSchema` `{ code }` | **200** `meSchema`; session cookie set | 401, 429 |
| `POST /api/auth/logout` | S A | none | **204**; cookie cleared | none |
| `POST /api/auth/reset` | V | `resetRequestSchema` `{ email }` | **202** always, whether or not the email exists | 429 |
| `GET /api/me` | S A | none | `meSchema`: user, tenant (null for admin), businesses the user can see | 401 (expired: the client returns to `/login`) |
| `GET /api/auth/csrf` | S A | none | `{ token }` | 401 |

Supabase Auth handles passwords, MFA and reset links behind these endpoints. The browser never talks to Supabase directly.

- **Auth providers** (`apps/api/src/auth/providers.js`): Supabase when `SUPABASE_URL` and `SUPABASE_ANON_KEY` are set. Otherwise a **dev provider** for local work and tests: every seeded user's password is `demo`, and `admin@pulse.test` and `both@harbour.test` must also enter a code from the shared demo secret in `packages/db/src/seed-data.js` (any authenticator app). The API refuses to start with the dev provider when `NODE_ENV=production` or `DATABASE_URL` is set. The Supabase provider is written but untested until Pulse creates the project.
- **Login:** any wrong email or password gets the same 401 message. `account_suspended` is only revealed after a correct password. A new session token is issued on every sign-in.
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
| `GET /api/usage` | S A | `usageQuerySchema` `{ cycle: current \| previous \| YYYY-MM-DD, businessId?, format: json \| csv }` | `usageResponseSchema` `{ cycle, rows }`, or `text/csv` when `format=csv`. Staff see their own businesses; admins see all, or one with `businessId`. | 400, 404 |

Usage rows show used against each business's allowance for that billing cycle. Nothing rolls over between cycles. A date picks the cycle that contains it. The cycle follows the tenant's billing day, and an event counts on the date it happened in the business's own time zone, so a cycle resets at local midnight. The limit is the tenant's allowance (`null` when the package doesn't include it). The CSV is named `usage-<cycle start>.csv`.

## Admin (Section 7; spec 12). Admin role only: staff get 403

| Method and path | Request | Response | Errors |
|---|---|---|---|
| `GET /api/admin/tenants?q=` | Search by name | `tenantListItemSchema[]`: name, plan, status, channels, usage warning | none |
| `POST /api/admin/tenants` | `tenantCreateSchema`: account name, plan code and version, setup fee, monthly rate, allowances, private-exception flag, activation date, billing day, businesses | **201** `tenantSchema`. Each business starts with a web form channel that is on. Logs `tenant.created`. | 422 (also when the plan code and version aren't in `plans`) |
| `GET /api/admin/tenants/:id` | none | `tenantSchema` with businesses and channels | 404 |
| `POST /api/admin/tenants/:id/status` | `tenantStatusChangeSchema` `{ action: activate \| suspend \| cancel, reason? }` | **200** `tenantSchema`. Lead history is kept. Suspending stops sign-in for that tenant's staff and turns channels that are on to fallback. Cancelling also stops sign-in and turns every channel off. Activating leaves channels as they are. Logs `tenant.suspended`/`tenant.cancelled` (warning) or `tenant.activated`. | 404, 409 (already in that state), 422 |
| `PATCH /api/admin/businesses/:id` | `businessProfileSchema` `{ name?, timeZone?, hours? }` | **200** `businessSchema` | 404, 422 |
| `PUT /api/admin/businesses/:id/faqs` | `faqSetSchema` `{ approverName, items[≤25] }` | **201** `{ version, approverName, approvedAt, items }`: a new version, the old one kept | 404, 422 |
| `GET /api/admin/businesses/:id/faqs` | none | Live FAQ set plus a list of earlier versions | 404 |
| `PATCH /api/admin/businesses/:id/routing` | `routingSchema` `{ callbackInbox, fallbackDestination }` | **200** `businessSchema`; logs `routing.changed` | 404, 422 |
| `PATCH /api/admin/channels/:id` | `channelUpdateSchema` `{ state?, monthlyLimit? }` | **200** `channelSchema`; logs `channel.state_changed` (a warning when turned off) | 404, 422 |
| `GET /api/admin/activity?level=&tenantId=&page=` | Filters | `activityListResponseSchema` `{ items: activityEntrySchema[], total, page, pageSize: 50 }`, newest first | 400 |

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
