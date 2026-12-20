# Leads status, revenue, agents overview: plan

Requested 20 Dec 2026. Plan only: nothing is built until it is approved.

## What exists today (checked in the code)

- Leads have five statuses: New, Assigned, Follow-up due, Booked, Closed. Booked and Closed count as
  done (no due date, never overdue). The status can only be changed by opening a lead; the table has
  tabs All, Overdue and Mine.
- The admin overview shows active businesses, usage warnings, failed deliveries and pending
  approvals. No money.
- Each account (tenant) stores its plan, monthly rate and setup fee in C$, its activation date and
  billing day; each business has a subscription to a plan. No payments are recorded (no card
  processor), so any revenue shown is what plans are worth, not money received.
- Agents have separate admin pages (Website agent, WhatsApp, Voice agent). No single page compares
  them.
- New clients: a visitor can request a plan at /signup (admin approves it under Approvals), or an
  admin adds the account under Businesses. The business dashboard (/app) already has Overview,
  Agents, Chat widget, WhatsApp, Calls, Billing, Team, Settings and Setup.

## 1. Leads: change status from the table, and Open / Done views

- A status menu in each row's Status cell: pick New, In progress, Follow-up due, Booked or Closed
  without opening the lead. Saved at once, recorded in the lead's history, undo on the toast.
- A new status **In progress** (someone is working on it). Assigned stays for leads given to an
  owner but not started.
- Tabs: **Open** (default: everything not done), **Overdue**, **Done** (Booked and Closed), **Mine**,
  **All**. The counts on the tiles follow the same rules.
- Moving a lead to Booked or Closed clears it from Open and Overdue; moving it back asks for a due
  date.
- Same for lead staff (/leads) and business owners (/app/leads); each still sees only their own
  leads (checked by the API).
- Effort: about 1 day.

## 2. Admin overview: revenue

- Tiles: **Monthly recurring revenue** (sum of active accounts' monthly rates), **Setup fees this
  month**, **Paying businesses**, **New this month**.
- Revenue by plan: for example "Website Lead Desk: 10 businesses × C$X = C$Y".
- Chart with a **Weekly / Monthly** switch: monthly recurring revenue and new accounts over the last
  12 weeks or 12 months, from activation dates (and cancellation dates, recorded from now on).
- Clearly labelled "plan value, not payments received" until a payment processor is connected.
- Effort: about 1.5 days (needs a cancellation date column for accurate history).

## 3. Admin: one Agents page

- One card per agent: **Website Lead Desk**, **WhatsApp**, **AI Receptionist (voice)**.
- Each shows: businesses using it (from their plans), active in the last 7 days, this month's usage
  (chats, WhatsApp conversations, call minutes), leads it created, and an estimated AI cost where
  we have it.
- A click opens the existing detail page. The sidebar gets one "Agents" entry with these three under
  it.
- Effort: about 1 day.

## 4. Adding a new client (for example Website Lead Desk)

Already possible; the plan adds a checklist so nothing is missed:

1. Businesses → **Add account**: plan Website Lead Desk, monthly rate, setup fee, activation date,
   business name and time zone.
2. Invite the owner (email); they sign in and finish **Setup** (hours, answers).
3. Copy the **chat widget code** from the business dashboard into their website.
4. Approve their answers; send a test chat; check the lead arrives.
5. Mark the account active.

New: a **Go-live checklist** on each account's page showing which of these steps are done.
Effort: about 0.5 day.

## 5. AI receptionist: four voices to choose from, or take turns

- Four female voices, the ones picked from the samples: **Helena** (default), **Andromeda**,
  **Thalia**, **Athena**.
- On /admin/voice, a **Voice** setting with two modes:
  - **One voice**: every call uses the voice picked (a short sample plays before saving).
  - **Take turns**: each new call uses the next of the voices ticked, in order (call 1 Helena,
    call 2 Andromeda, …). A call keeps the same voice from start to end, including after an
    unanswered transfer.
- The calls list shows which voice each call used, so answers and caller reactions can be compared.
- Saved per business (admins only; the API checks), recorded in the activity log. `VOICE_AGENT_VOICE`
  in `.env` stays as the fallback.
- Note: taking turns is useful for comparing voices; for everyday use one fixed voice keeps the
  brand consistent.
- Effort: about 1 day.

## 6. Business dashboard

No new build: it exists at /app. After this plan is built, a short walkthrough (screenshots) of what
a client sees.

## Order and total

1 → 2 → 3 → 4 → 5. About 5 days in all, with tests. Deskavo's demo (22 Dec) and voice agent come first.

## Decisions needed

- Add the **In progress** status (recommended), or use Assigned for it.
- Revenue in C$ only (recommended), as plans are priced in C$.
