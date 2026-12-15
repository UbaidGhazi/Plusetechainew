# Booking Assistant — plan from Coming soon to live

**Status:** Coming soon (not built) · **Plan:** C$59/month + C$149 setup · **Allowance:** 1 booking page, 1 calendar, 3 appointment types, 100 booking requests a month · **Code:** `booking_assist`

**What the site promises:** customers pick a service and request a preferred time on a booking page; the team receives organized requests and confirms based on availability.

**Review test (page 10):** staff receive the requested service and time; confirmation follows the defined workflow.

## What to build
- A **public booking page** per business (`/book/<business>`): pick one of up to 3 appointment types, preferred dates and times, contact details with consent. It is a **request**, not a confirmed booking.
- Each request becomes a **lead** with the service, preferred times, an owner and a due time, plus a staff alert.
- **Staff confirm** in the dashboard: choose a time, then a confirmation message goes to the customer (email first). Declined or changed times are recorded.
- **Calendar:** phase 1 shows the business's opening hours and staff-entered blocked times; phase 2 (separate decision) reads free/busy from Google or Microsoft calendar.
- **Allowance:** 100 requests a month, alert at 80%; at the cap the page shows the contact form.

## Steps
1. Design the booking page, staff confirm screen and messages (approve before build).
2. Decide the confirmation channel (email via the shared email provider; text messages later) and whether calendar sync is in phase 1.
3. Build: booking page, API with plan, allowance and spam checks (rate limit, honeypot, as the inquiry form), lead creation, confirm flow, messages, tests (including another business's page never shows this business's data).
4. Accessibility check of the public page (keyboard, screen reader, phone).
5. Switch to Available now; pilot one business for two weeks.

## Rules that must hold
- Nothing is booked automatically: staff confirm every request.
- No health or other sensitive details asked on the form.

## Done means
The review test passes on staging with real email, the accessibility check passes, and the pilot runs two weeks.
