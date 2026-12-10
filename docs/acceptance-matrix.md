# Deskavo — acceptance test matrix

Answer to the management review of 09 Dec 2026 (pages 10–11): the product tests on page 10 and the P0 items of the work order, recorded to the review's evidence standard. Owner of every row: Ubaid Ur Rehman.

**Not a launch approval.** Everything here ran locally, on test data, with simulated phone and AI providers. Nothing was charged and no live provider, number or customer account was used.

**Run date:** 11 Dec 2026. **Retest date:** after each blocker below is cleared, and again before launch on the production host.

## Environment and test accounts

| | |
|---|---|
| Environment | Local build of master (uncommitted review changes, steps 1–9). API on PGlite with seeded test data. The phone line is the voice simulator (`@pulse/voice`, signed events). The AI chat uses its approved-answer mode (no model key). Notifications go to a test sender. |
| Test accounts (password `demo`, seeded) | Admin `admin@pulse.test` · Pulse lead staff `sales@pulse.test` · Harbour Group owner of two businesses `both@harbour.test` · Harbour Business A staff `a@harbour.test` · Harbour Business B staff `b@harbour.test` · Maple Grove Realty owner `staff@maplegrove.test` (Website Lead Desk, site key `pk_demo_maple_7f3a2c91`) · suspended `leo@maplegrove.test` |
| Commands | `npm test -w apps/api` · `npm test -w apps/web` · `npm test -w apps/voice` · `npm test -w packages/shared` · `npm test -w packages/db` · `npx playwright test widget acceptance leads auth app solutions --project=desktop --project=widget-desktop --project=acceptance` (in `apps/web`) |
| Totals on 11 Dec | API 261/261 · web 277/277 · voice 3/3 · shared 45/45 · db 23/23 · acceptance browser tests 46 passed, 2 skipped by design (desktop, widget and acceptance projects) |

Evidence links point to the automated test that performs the check; each prints its own pass or fail. Recordings and screenshots are listed under "Recordings and screenshots".

## Product tests (review page 10)

| # | Test | Input | Expected | Actual | Result | Evidence | Defect |
|---|---|---|---|---|---|---|---|
| 1 | Reply Studio | A complaint | Appropriate draft, not sent automatically | Not built. Marked "Coming soon" on every page; plan requests for it are refused. | **Not run** | `landing.test.jsx` "marks each assistant available now or coming soon"; `planRequests.test.js` "refuses Coming soon plans" | B-1 |
| 2 | Content Studio | Cleaning campaign brief | Relevant posts and scripts | Not built. Marked "Coming soon". | **Not run** | as row 1 | B-1 |
| 3 | WhatsApp Lead Desk | A quote inquiry | Correct classification and routing via the supported method | Demo: first message opens a lead and gets the greeting (away message after hours); staff pick and edit a saved reply, label the chat and book; nothing replies on its own. The live product is set up on the customer's own WhatsApp Business app, which this environment cannot drive. | **Pass (demo)** · live not run | `whatsapp.test.jsx` (9 tests); `e2e/solutions.spec.js:105` | B-3 |
| 4 | Review Assistant | Negative review | Professional draft, no invented facts | Not built. Marked "Coming soon". | **Not run** | as row 1 | B-1 |
| 5 | Booking Assistant | Requested service and time | Staff receive it; confirmation follows the defined workflow | Not built. Marked "Coming soon". The landing page shows the intended flow (staff confirm) as an illustration only. | **Not run** | as row 1 | B-1 |
| 6 | Website Lead Desk | An approved FAQ, then an unknown or price question | Approved answer; unknown question handed to a person | Approved FAQ answered word for word; price and unknown questions handed to staff with nothing invented; the 11th message and an AI failure both get the contact form; the inquiry becomes a lead for that business only. | **Pass** | `e2e/widget.spec.js:33` (acceptance 6), `:71` (acceptance 4); `e2e/acceptance.spec.js:52`, `:66`; `e2e/solutions.spec.js:76`; `widget.test.js`; `demo.test.js:31` | — |
| 7 | AI Receptionist | A call that leaves a callback request | Details captured, summary sent | The AI says it is an AI, answers only from the chosen business's FAQs, collects name, number and reason, and the summary reaches only that business's inbox, alerts and lead list. Caller details are not kept on the call record. Tested through the simulator; no real phone number is connected. A separate after-hours greeting is not a feature today, so the call is tested at any hour. | **Pass (simulated)** · real call not run | `voice.test.js:165`, `:183`, `:201`; `e2e/solutions.spec.js:28`, `:56` | B-3 |
| 8 | Unified Lead Desk | A phone callback and a website inquiry for one business | Both reach the same, correct business inbox | Both became leads of Harbour Business A (channels "phone" and "chat"); Business B, on the same phone number, received neither. | **Pass (simulated)** | `apps/api/test/unified.test.js` (new in step 10) | B-3 |
| 9 | Multiple-business dashboard | Owner of two businesses switches; staff of one try the other | Correct data, no cross-account access or leakage | The owner sees both Harbour businesses; staff see only their own. Business A cannot read Business B's leads or usage by list, URL or filter; another account's business and lead answer "not found"; CSV export has only the user's leads. | **Pass** | `dashboards.test.js:83`, `:107`; `business.test.js:112`, `:155`; `e2e/leads.spec.js:103`, `:174`; `e2e/app.spec.js:68` | — |
| 10 | Usage and billing | Use up the allowance | Agreed limit and overage behaviour; checkout and cancellation tested | 80% alert once per business; at the cap only that business stops (calls go to voicemail, chat shows the contact form), the other stays live; concurrent calls cannot exceed what is left; nothing rolls over; nothing is charged automatically (there is no overage charge by design). **Checkout and cancellation do not exist yet.** | **Partial**: limits pass · payments and cancellation not run | `voice.test.js:220`, `:239`, `:263`, `:313`, `:498`; `admin.test.js:179`; `e2e/acceptance.spec.js:66` | B-2 |

## Work order P0 items (review page 11)

| P0 item | Actual | Result | Evidence | Defect |
|---|---|---|---|---|
| Every advertised product is functional or marked Coming Soon | 4 live plans labelled "Available now"; Reply Studio, Content Studio, Review Assistant and Booking Assistant labelled "Coming soon" on the landing page, plan comparison, Pricing and FAQ; they offer "Request a demo", not "Choose this plan", and the API refuses requests for them. | **Pass** | `landing.test.jsx:156`, `pricing.test.jsx`; `planRequests.test.js:74`; `adminPanel.test.js:122`; `dashboards.test.js:136` | B-1 |
| Reconcile allowances with retail prices and actual costs | Commercial decision; prices and allowances on the site are unchanged from `plans.js`. | **Not engineering** | — | B-4 |
| Account isolation, access permissions, customer data security | Every request checks session, role and business in the API; staff, owners, lead staff and admins each reach only their own screens and data; writes without the CSRF token are refused; suspended accounts are stopped; removed staff are signed out at once. Admins and lead staff need a 6-digit code in production (skipped only on a local machine with `DEV_SKIP_MFA`). No outside penetration test yet. | **Pass** (local) | `e2e/auth.spec.js` (8 tests); `dashboards.test.js:58`–`:152`; `leads.test.js:173`, `:263`; `business.test.js:187`, `:196`; `auth.test.js` | B-7 |
| Payments, usage limits, cancellation, subscription activation | Usage limits: pass (row 10). Activation: a plan request is checked, stays "setting up" until an admin approves, and the plan only changes on approval. Payments and cancellation: not built. | **Partial** | `planRequests.test.js:161`; `business.test.js:149`; `adminPanel.test.js:167` | B-2 |
| Live chat, telephone demos and lead handover | Website chat, the phone demo and the WhatsApp demo work end to end and hand leads to staff (rows 3, 6, 7, 8). The Deskavo assistant on the public site answers from approved answers and points prices to Pricing. Live phone and WhatsApp are not connected. | **Pass (demo and simulated)** | rows 3, 6, 7, 8; `assistant.test.js:26`, `:52`; `e2e/assistant.spec.js` | B-3 |

## Open blockers for management

| ID | Blocker | Needs |
|---|---|---|
| B-1 | Reply Studio, Content Studio, Review Assistant and Booking Assistant are not built; they are sold only as "Coming soon" with "Request a demo". | Decide build order, or keep them off sale. |
| B-2 | No checkout, online payment or cancellation flow. The site says "You do not pay online" and "cancellation terms are confirmed with you before your plan starts". | Decision 3 (notice period, refunds, data on cancel), then a payment provider in test mode. |
| B-3 | No live providers: phone number and voice service, WhatsApp setup on a real customer phone, production AI model key, real email delivery. | Provider accounts and approval for paid integrations (the review says not to authorize these without management approval). |
| B-4 | Allowances not reconciled with prices and operating costs. | Commercial decision. |
| B-5 | `deskavo.ca` not pointed at a deployment; hosting location and data retention periods not decided. The site is ready for the domain (step 9). | Hosting choice, retention table, DNS. |
| B-6 | Analytics not added. | Decision 4 (tool, and a cookie notice). |
| B-7 | Production sign-in provider (Supabase) is not yet tested; local testing uses the dev sign-in. | Set up the production auth project, then rerun the access tests against it. |

## Known defects (not blockers)

| ID | Defect | Where | Status |
|---|---|---|---|
| D-1 | Admin Activity and Usage pages are 382 px wide on a 360 px phone after other tests add data. | `e2e/sweep.spec.js:136`, `:214` (360 px) | Open, pre-existing |
| D-2 | Landing page's largest content appears in about 5.2 s on the throttled-phone test; target 2.5 s. Machine-dependent. | `e2e/sweep.spec.js:270` | Open; recheck on the production host |

## Recordings and screenshots

Not made yet. Each test above can be recorded with Playwright's video option (`use: { video: 'on' }`); the recordings of rows 3, 6, 7 and 9 are still to be supplied.

## Change log

Steps 1–9 of the review are logged in `docs/website-review-plan.md` (Change log). Step 10 added this matrix and `apps/api/test/unified.test.js`.
