# Three dashboards: build plan

Source: the "three dashboards" brief (admin panel, lead panel, business dashboard).
It extends what Sections 3-9 built; it does not start over. Each step stops for review.

## What already exists

- Tenants, businesses, memberships, channels, FAQ sets, leads, add-only notes, usage events
  (de-duplicated by provider event ID), activity log, sessions with CSRF, dev sign-in with MFA.
- One versioned plans file: `packages/shared/plans.js`.
- Lead tracker (`/app/leads`), usage (`/app/usage`), admin tenants and activity (`/admin/*`).
- Seed: Pulse's own business, Harbour Group (2 businesses, AI Receptionist) and
  Maple Grove Realty (Website Lead Desk), with usage near 80%.
- Roles are only `staff` and `admin`, and the plan sits on the tenant.

## Step 1: foundation (this step)

1. Roles become `admin`, `lead_staff`, `owner`, `business_staff`. Each role has one home:
   `/admin`, `/leads`, `/app`.
2. Plan access in the plans file. Each plan lists its agents (voice, web chat, form, saved replies).
   Four plans are marked Coming soon. One function, `screensFor`, decides the `/app` screens from
   the plan and the role. The website, the dashboards and the API all use it.
3. Data: migration 007.
   - New roles.
   - `users.tenant_id`.
   - `subscriptions` (one per subscriber business): plan code and version, activation date,
     billing day, and screens an admin has closed.
4. Seed:
   - Sam Sales becomes lead staff.
   - Omar Diaz and Mia Tran become owners.
   - Hana Lee, Priya Shah and Leo Gray become business staff.
   - Each subscriber business gets a subscription.
5. API:
   - Every route lists the new roles.
   - `/api/me` returns the role's home and the screens per business.
   - A plan check answers "not found" for a screen outside the plan.
6. Web:
   - Role guards for `/admin`, `/leads` and `/app`.
   - A screen guard that shows "not found" outside the plan.
   - One shared layout whose sidebar comes from role and plan.
   - Screens built in later steps show a short placeholder.
   - The browser mock API follows the same rules.
7. Tests:
   - role redirects
   - business A cannot read business B
   - Website Lead Desk has no Calls screen, and AI Receptionist has no Chat widget screen
   - the API refuses screens outside the plan

## Step 2: sign-in and role redirects (done, waiting for review)
- One `/login`. Entry labels Business, Lead staff and Admin (`?as=`) change the wording only.
- The server returns the role's home in the sign-in answer and in `/api/me`.
- MFA is required for admins and lead staff. An account that needs it and has none gets
  `mfa_setup_required`, revealed only after the right password. Sam Sales (lead staff) now uses MFA.

### Step 2 as first planned
- One `/login`. The server picks the home from the role. The entry labels only change wording.
- MFA is required for admin and lead staff, and offered to owners.
- Suspended accounts see the support message.
- Supabase provider behind the same interface; it stays untested until a project exists.

## Step 3: business dashboard (`/app`) (done, waiting for review)
- Screens: Overview, Leads, Calls, Chat widget, Businesses, Business detail, Agents, Usage,
  Plan and billing, Team, Settings. Each is shown and checked by plan and role.
- API: `/api/app/*` in `apps/api/src/routes/business.js`. Every route names its screen, so a business
  outside the plan, or another tenant's business, gets 404.
- Owners change hours and time zone themselves. Routing, FAQs, new businesses, plan changes and
  cancellations are requests to Deskavo (`change_requests`, migration `008`). Admins approve them in step 4.
- Team: owners invite and remove business staff. A removed person is signed out at once; their leads
  and notes stay. The invite email is simulated (one log line, no address).
- Settings: lead email alerts per person (`users.notify_email`), CSV exports, support contact.

## Step 4: admin panel (`/admin`) (done, waiting for review)
- Screens: Overview (the admin home), Businesses with tabs (Profile, Routing, Channels, Dashboard
  access, Usage, Account with billing status), Approvals, Plans and pricing, Usage, Users, Leads,
  Activity log. FAQs stay in the Channels tab, versioned with an approver.
- API: `apps/api/src/routes/adminPanel.js`, admins only, every change logged. Migration `009` adds
  `users.mfa_enabled`, the `mfa_setup` session kind, `plans.created_at` and `change_requests.decision_note`.
- Usage limits: the channel's monthly cap, then the account's agreed allowance, then the plan's
  allowance. Admins filter usage by customer and export it.
- Two-step sign-in: an admin or lead staff account without it sets it up at sign-in (setup key typed
  into an authenticator app). Owners and staff turn it on in Settings. An admin resets it in Users.

## Step 5: lead panel (`/leads`) (done, waiting for review)
- Pulse's own leads only. Most of it was built in Section 6 (tabs, filters, tiles, drawer, add-only
  notes, history, owner email alert, CSV export, conflict message) and is shared with `/app/leads`
  and `/admin/leads`. Step 5 adds:
  - Lead panel wording on `/leads` (and Admin panel wording on `/admin/leads`).
  - "<name> gets an email alert." on saving a lead assigned to someone else.
  - The brief's tests for lead staff: the CSV holds only Deskavo's leads, and two people editing one
    lead get the conflict message (API, web and e2e).

## Step 6: plan request flow (done, waiting for review)
- `/pricing`: plans available now get "Choose this plan" (to `/signup?plan=…`); "Request a demo" stays.
- `/signup`: the plan request form (plan, name, work email, phone, business, time zone, note,
  consent, spam trap). It creates a `plan_requests` row and shows a `PR-` reference. No account.
- Approvals: "Plan requests from the website" above subscribers' requests. Approving (with the
  visitor's answers prefilled) creates the account as **Setting up** (`onboarding`), its business,
  subscription, the plan's channels switched off and the owner; the invite email is simulated.
- `/app/setup`: the owner's only page while the account sets up: time zone, hours, callback inbox,
  fallback destination and FAQs per business, then "Submit for activation" (an `activation`
  change request). Then it shows "Sent for activation".
- Approving the activation publishes the FAQs (the admin is the approver), switches the channels on,
  sets the activation date to that day and makes the account active. The dashboard opens.
- Migration `010_plan_requests.sql`. Tests: API (11), web (7), one e2e of the whole flow.

## Step 7: permission, plan-gating and mobile pass (done, waiting for review)
- **Keyboard and 360 px on every screen:** `e2e/sweep.spec.js` now walks every page of the three
  dashboards, /pricing, /signup, the approve-plan-request dialog and /app/setup, at desktop and 360 px:
  no axe (WCAG 2.1 AA) violations, no sideways scrolling, every control reachable with Tab and showing
  a focus ring. It found one problem: "Choose this plan" was named "Choose <plan>" for screen readers
  (fixed to "Choose this plan: <plan>").
- **Built files:** `npm run check:built` (after `npm run build`) scans `apps/web/dist` and
  `apps/widget/dist` for API-key shapes, secret variable names, any secret value from `.env` and the
  C$50 / founding offer text. It prints the file and the kind of problem, never the value.
- The styleguide dialog and toast e2e tests failed since the assistant joined that page (two live
  regions); their locators now point at the toast.

### The brief's tests and where they run

| Brief test | Where |
|---|---|
| Owner cannot open /admin or /leads; lead staff cannot open /admin or /app; business staff get no Plan and billing or Team | API `dashboards.test.js`; web `router.test.jsx`, `auth.test.jsx`; e2e `auth.spec.js`, `app.spec.js` |
| Business A cannot see Business B's leads, calls or usage (URL or API) | API `business.test.js` (calls), `admin.test.js` (usage), `leads.test.js`; web `mocks.test.js`; e2e `auth.spec.js` |
| Website Lead Desk: no Calls screen, calls API refused; AI Receptionist: no Chat widget | API `dashboards.test.js`, `business.test.js`; web `app.test.jsx`; e2e `app.spec.js`, `auth.spec.js` |
| A plan change in Dashboard access changes the screens on next load | API `dashboards.test.js`, `adminPanel.test.js`; web `app.test.jsx` |
| A plan request creates no account until an admin approves it | API `planRequests.test.js`; web `planRequest.test.jsx`; e2e `admin.spec.js` (step 6) |
| Usage alert once at 80%; at the cap only that business falls back; duplicate events count once | API `voice.test.js`; e2e `acceptance.spec.js`, `widget.spec.js` |
| A lead past its due date is in Overdue; two people editing one lead get a conflict | API `leads.test.js`; web `leads.test.jsx`; e2e `leads.spec.js` |
| Lead staff CSV export contains only permitted leads | API `leads.test.js`; e2e `leads.spec.js` |
| Keyboard-only and 360 px pass on every screen | e2e `sweep.spec.js` (desktop and 360 px projects) |
| Built files contain no API key and no C$50 offer text | `npm run check:built`; `scripts/check-built.test.js` |

## Decisions for Babatunde (collected as we go)

From step 1:

1. **The plan moves to each business.** `subscriptions` holds it, but `tenants` still has the plan,
   rate, allowances and billing day that usage and billing read today. Step 4 would move those reads
   to `subscriptions` and drop the tenant copies. This changes the Section 3 schema he approved.
2. **What business staff see:** Overview, Leads, Calls, Agents, Usage and Settings. They don't see
   Chat widget, Businesses, Plan and billing or Team.
3. **Dashboard access can only close screens the plan opens** (Calls, Chat widget, Agents, Usage).
   It can't open a screen that the plan doesn't include.
4. **Admins read all leads at `/admin/leads`.** They don't use `/leads`, which is for lead staff only.
5. **Two kinds of refusal.** A wrong role gets 403 (as before). Another business, or a screen outside
   the plan, gets 404.
6. **The seed has 93 leads, not the 40 in the brief.** 85 belong to subscribers and 8 to Pulse. The
   existing tests page through more than 25 leads. Say if it should be exactly 40.
7. **WhatsApp Lead Desk** opens the lead screens with a "saved replies" agent, and no Calls or
   Chat widget.
8. **Reply Studio, Content Studio, Review Assistant and Booking Assistant** are Coming soon in the
   dashboards. The public pricing still lists them with prices. Should the website say Coming soon too?

From step 2:

9. **An admin or lead staff account without MFA cannot sign in.** It is told to ask an admin. Setting
   MFA up (scanning a code) and "reset MFA" are built with Users in step 4 and the invite in step 6.
   With Supabase this uses its own MFA enrolment.
10. **"Offered to owners"** means an owner can turn MFA on from Settings (step 3). Business staff may
    also turn it on. Neither is forced.
11. **Entry labels change wording only.** Choosing "Admin" and signing in with a business account
    still opens `/app`.

From step 3:

12. **MFA for owners moves to step 4.** Turning MFA on needs the same setup screen (scan a code) as
    admins and lead staff, so it is built once, in step 4. Settings does not offer it yet.
13. **Only one pending request of a kind per business.** A second routing request for the same
    business gets "A request like this is already waiting for Deskavo". New-business requests can stack.
14. **An invited staff member is active at once.** There is no "invited" state until the invite email
    and first sign-in exist (step 6).
15. **Calls shows the callback summary from the lead**, not a transcript. A call with no lead (for
    example voicemail) shows "Caller left no details".
16. **Owners are not on the Team list as removable**, and an owner cannot remove themself. Changing
    the owner is an admin task (step 4).

From step 4:

17. **A price change is a new plan version in the database.** Existing businesses stay on their
    version; a plan change moves a business to the newest one. The public pricing page still reads
    `plans.js`, so it does not show a new version until that file changes.
18. **The agreed allowance on the account wins over the plan's.** A business with a channel cap uses
    the cap first. The account copies (plan, rate, allowances) are still there; dropping them is open (decision 1).
19. **Two-step setup and reset are built for the dev sign-in only.** With Supabase they wait for the
    project. There is no QR code: the setup key is shown in groups of four and as an `otpauth` link.
20. **Approving a cancellation switches every channel of that business off.** Leads and history stay.
    The account itself stays active until an admin cancels it.
21. **A plan change adds the new plan's channels switched off** (the web form on). Closed screens stay
    closed only where the new plan still opens them.
22. **Owners are created in Users or in the Dashboard access tab.** Business staff are still invited by
    their owner. Roles change only within Deskavo's team or within one account.
23. **The minute cap per business is the voice channel's monthly limit**, edited in the Channels tab.
    Usage links each business to it.
24. **Coming soon plans show no price editor** in the panel (the API would accept one).
25. **An owner cannot turn two-step sign-in off themself.** An admin resets it.
26. **Decided requests list the latest 200.**

From step 5:

27. **Lead staff have no Settings page.** They cannot turn lead email alerts off or see two-step
    sign-in there; it is always on for them and an admin resets it. Say if they need one.
28. **The lead panel is the same screen as the business dashboard's Leads,** with different wording.
    Lead staff can add a lead by hand (for example a phone enquiry), as subscribers can.

From step 6:

29. **A plan request is not a lead.** It goes to Approvals only, not the lead panel. Say if Deskavo's
    sales team should also see it as a lead.
30. **A new account is "Setting up" until its activation is approved.** The owner can sign in but
    sees only the setup page. An admin cannot switch it on by hand, only cancel it.
31. **Channels are linked at approval, switched off, and switch on at activation.** "Goes live from
    the activation date" is the day the admin approves the activation.
32. **Hours, time zone and routing are saved when the owner submits; FAQs wait for approval** and are
    published with the approving admin as approver, like every FAQ change. There is no draft saving
    before submit.
33. **The rate and setup fee come from the plan's newest version; no allowance is agreed** (the plan's
    apply). Billing day defaults to today's date (up to 28) and can be changed in the approve dialog.
34. **The invite email is simulated:** one server log line, without the address. The owner signs in
    with the dev password. Two-step sign-in is offered to owners, not required.
35. **One business per plan request.** More businesses are added later through a new-business request.
36. **Coming soon plans cannot be requested** on `/signup` (only a demo).
37. **A rejected activation does not tell the owner why.** The setup page opens again for a new
    submit; the admin's note stays with the request.
