# Admin guide

For Pulse admins (role `admin`). Admins sign in with email, password and a 6-digit authenticator
code. Every change below is checked by the API and written to **Admin → Activity**.

## Tenants

- **Admin → Tenants** lists every customer account with its plan and status.
- **New tenant**: name, plan (from the versioned price list), setup fee and monthly rate, activation
  date, billing day (1–28) and the first business. Prices come from `packages/shared/plans.js`; a new
  price is a new plan version, never an edit.
- Open a tenant to see its tabs: Profile, Routing, Channels, Usage, Account.

## Profile (per business)

- Name, time zone and opening hours. Hours are read to phone callers.
- **Approved FAQs**: up to 25 question-and-answer pairs, with the approver's name. Publishing makes a
  new version; the newest version is live for chat and phone at once. Older versions stay for audit.
  Only publish answers the client has approved in writing. Never put prices or availability promises
  in an answer unless the client approved that exact wording.

## Routing (per business)

- **Callback inbox**: where phone callback summaries are sent.
- **Fallback destination**: the approved voicemail box (phone) or contact address used when AI is
  off, capped or failing. Changing either asks for confirmation and is logged.

## Channels (per business)

- Voice, web chat and form switch **independently**: On, Fallback or Off, each with confirmation.
  Turning one off leaves the others and all leads untouched (acceptance test 8).
- **Monthly limit** per channel (voice minutes, chat sessions) has no screen yet: it is set through
  `PATCH /api/admin/channels/:id` with `{ "monthlyLimit": n }` (or `null` for the plan allowance),
  signed in as admin. This is also logged. See [known-issues.md](known-issues.md).
- A web chat channel's public **site key** and **allowed domains** have no screen yet either; they are
  set in the database during onboarding. The widget only loads on the allowed domains.

## Usage

- **Admin → tenant → Usage** and **/app/usage** (staff) show this cycle's voice minutes and chat
  sessions per business against the allowance, a warning at 80%, the previous cycle, and CSV export.
- Cycles follow the tenant's billing day in each business's time zone. Nothing rolls over; there are
  no automatic overages. At the cap that business's callers and visitors get the fallback.

## Account

- **Suspend**: staff sign-in is refused with a support message; live channels move to Fallback.
- **Cancel**: all channels Off. **Activate**: restores sign-in; channels stay as they are, so turn
  each back on deliberately. Each asks for confirmation and an optional reason, and is logged.

## Activity

**Admin → Activity** shows the newest 50 entries per page: changes, warnings (80%, cap), fallbacks,
incidents (marked "Incident"), failed and retried alert deliveries, and phone usage mismatches.

## Exports

- Leads: **Leads → Export CSV** (staff see only their businesses; admins all).
- Usage: **Usage → Export CSV** by business and cycle.
- Full database export: see [runbook.md](runbook.md#data-export).
