# Website Lead Desk — complete product document

**Deskavo · Available now · Plan code `website_lead_desk`**
Last updated 12 Dec 2026. Written from the code on master (commit d7fd6d1 and later). Where the product is not finished, this document says so.

---

## 1. Summary

Website Lead Desk puts a chat on a business's website. The chat answers common visitor questions **only from answers the business has approved**, hands everything else to the business's team, and turns each inquiry into a **lead** with a status, a next action and a due date. When the chat cannot help, the visitor gets a contact form, so the inquiry still reaches the team.

Who it is for: service businesses whose website visitors ask the same questions again and again, and whose inquiries get lost in email or go unanswered after hours.

---

## 2. Plan, price and allowance

| | |
|---|---|
| Monthly price | C$69 a month, in Canadian dollars, before tax |
| Setup fee | C$199, once |
| Included each month | 1 website, 25 approved FAQs, 200 chat sessions |
| At the limit | Visitors see a contact form instead of AI replies. Nothing is charged automatically. |
| Usage alert | At 80% of the monthly chat sessions |
| Unused allowance | Does not roll over to the next month |
| Payment | No online payment. Deskavo confirms the plan and billing details with the business before it starts. |

Source of truth for prices and allowances: `packages/shared/plans.js`.

---

## 3. What it does, and what it never does

**It does:**
- Answer visitor questions from the business's approved FAQs.
- Label every reply as AI: a visible "AI" label on each message from the assistant, "AI assistant" in the chat header, and its first message says it is an AI.
- Capture the visitor's name, contact details and request as a lead.
- Give each lead a status, a next action and a due date.
- Show a contact form when it can't help.

**It never:**
- Answers from outside the approved FAQs.
- Quotes prices or promises availability.
- Gives advice (financial, legal or other).
- Books appointments on its own.
- Keeps chatting after 10 AI replies in one session: the contact form takes over.

---

## 4. How it works for a visitor

1. **The visitor opens the chat** on the business's website. The first message says what it is:
   > "Hi! I'm the AI assistant for *[business name]*. I can answer common questions from approved answers. For anything else, I'll pass you to a person."
2. **The visitor asks a question.** The chat looks for the approved FAQ whose question best matches the visitor's words, and replies with that FAQ's approved answer, word for word.
3. **The question goes to a person** instead when:
   - it is about **prices, costs, fees, quotes, discounts, availability, bookings or reservations, advice or recommendations, investments, mortgages or legal matters**, whatever the FAQs say;
   - no approved FAQ matches;
   - the visitor has already had **10 AI replies** in this chat session.
   The chat then asks for the visitor's details through the contact form.
4. **The contact form** asks for: name, email or phone (at least one), what they need (up to 1,000 characters) and a consent tick so the business can contact them. A hidden spam-trap field stops simple bots.
5. **If the chat is unavailable** (the answer service fails, the channel is switched off, or the monthly chat limit is reached), the visitor sees the contact form straight away, so the inquiry is never lost.
6. **The visitor gets a reference** when the form is sent, and the business's team takes it from there.

Each chat session counts once against the monthly allowance, when it starts. AI replies within a session are counted separately, up to 10.

---

## 5. What the business sees

**The lead.** Every contact form sent from the chat becomes a lead for that business with:
- channel: **chat**
- status: **New**
- next action: **"Reply to chat request"**
- due date: **the next business day** (Monday to Friday) in the business's time zone
- the visitor's name, email and/or phone, and request

Staff alerts are created for the business's team when a new lead arrives (see "Known gaps": email sending is not connected yet).

**The lead tracker** (dashboard → Leads): every lead with its status, owner, next action and due date. Leads past their due date show as **Overdue** and are listed first. Staff can assign owners, change status, add notes and export their own business's leads as CSV.

**The Chat widget screen** (dashboard → Chat widget, for web chat plans only):
- the greeting visitors see
- the approved FAQs the chat answers from
- whether the contact form is on and where its messages go
- **chat sessions used this cycle** against the limit
- the **install code**, with a "Copy code" button

**Changing the FAQs.** The business requests FAQ changes from its business page; Deskavo reviews and approves them. Each approved set is a new version, and the chat always answers from the latest approved version.

**Who sees what.** Owners see every business in their account; staff see only their own business. One business can never see another business's leads, usage or settings.

---

## 6. Setup and onboarding

Deskavo sets it up with the business. The business approves every word before it goes live.

| Service | What happens |
|---|---|
| Consulting | Deskavo and the business pick the most-asked questions and write up to 25 approved answers together. |
| Integration | Deskavo adds the chat to one website and tests it on phones and computers. |
| Training | A short walkthrough for the team: working the lead list, owners and due times. |

**Onboarding steps (Deskavo admin):**
1. The business requests the plan (`/signup`) or through a demo request. Nothing is created until an admin approves.
2. Admin approves; the account and business are created.
3. Business profile: name, time zone, hours.
4. FAQs: up to 25, written with the business, approved, saved as a version.
5. Web chat channel: allowed website domain(s), monthly chat limit, contact form on, where form messages go.
6. Staff accounts invited; each signs in to their own business only.
7. Install code added to the website and tested (section 7).
8. Launch gate (`docs/handoff/launch-gate.md`) filled in and approved, then the plan is activated.

---

## 7. Installing the chat on a website

The business (or their web person) adds one line to every page where the chat should appear, just before `</body>`:

```html
<script src="https://<deskavo api address>/widget.js" data-site-key="pk_..." async></script>
```

- `data-site-key` is the business's site key, shown on the Chat widget screen with a "Copy code" button. It is public and not a secret.
- The chat only loads on the **allowed domains** set for that business. On any other site the browser refuses to show it.
- Works on phones and computers. Tested with the keyboard (Escape closes it), screen-reader labels and an automated accessibility check.

---

## 8. Privacy and security

- **No chat message text is stored.** Deskavo counts sessions and replies; it keeps only what the visitor sends in the contact form, as the lead.
- **Approved answers only.** The chat cannot write its own answers; it returns an approved FAQ answer or hands over to a person.
- **Labelled as AI:** every assistant message shows a visible "AI" label (screen readers hear "AI assistant:"), the header shows "AI assistant", and the first message says so.
- **Locked to the business's website.** The chat panel's security policy lists only the business's allowed domains; requests from other sites are refused.
- **Counting happens on the server**, never in the browser, so limits cannot be bypassed by reloading the page.
- **Rate limits:** 30 chat messages per visitor IP address per minute (default); inquiry form submissions are rate limited too.
- **Consent** is required before a contact form is sent.
- **Business separation:** every request is checked for session, role and business in the API; one business's data is never shown to another.
- Data retention periods are not decided yet (`docs/handoff/retention.md`); until they are, the site does not state them.

---

## 9. Limits at a glance

| Limit | Value | What happens at the limit |
|---|---|---|
| Websites | 1 | — |
| Approved FAQs | 25 | Changes beyond 25 are refused |
| Chat sessions a month | 200 | New visitors see the contact form; an alert is logged once per cycle |
| Usage warning | 80% (160 sessions) | Logged once per cycle and shown to admins |
| AI replies per session | 10 | The 11th message gets the contact form, even after a page reload |
| Messages per visitor | 30 a minute | Further messages are refused for that minute |
| Contact form request | 1,000 characters | Longer text is refused with a message |

---

## 10. Technical reference

| Part | Where |
|---|---|
| Loader script | `GET /widget.js` (built from `apps/widget`, served by the API) |
| Chat panel (iframe page) | `GET /widget/frame` — refused outside the allowed domains |
| Widget settings | `GET /api/widget/config?siteKey=…` — greeting, state (on, fallback, off) |
| Chat message | `POST /api/chat` with `siteKey`, `sessionId`, `message` (up to 500 characters). Answers `{ reply, repliesLeft, state }`; `state` is `ok`, `handoff` (a person should reply) or `fallback` (show the form) |
| Contact form | `POST /api/inquiries` with the form fields, `siteKey` and an idempotency key (a repeated submission makes one lead) |
| Answer rule | `matchFaq` in `packages/shared/chat.js`: never answers questions matching the "never answer" list; otherwise the approved FAQ sharing the most meaningful words with the question |
| Limits | `CHAT_REPLIES_PER_SESSION = 10`, `USAGE_WARN_RATIO` (80%) in `packages/shared/constants.js`; monthly limit from the channel or the plan |
| Dashboard screen | `apps/web/src/pages/app/ChatWidget.jsx` (`/app/chat-widget`) |
| Code | `apps/api/src/routes/widget.js`, `apps/api/src/routes/inquiries.js`, `apps/widget/src/` |

---

## 11. Test status

| Check | Result | Evidence |
|---|---|---|
| Approved FAQ answered; price and unknown questions handed to a person, nothing invented | Pass (local) | `apps/web/e2e/widget.spec.js` acceptance 6; `apps/api/test/widget.test.js` |
| 11th message gets the contact form, even after a reload | Pass | `widget.spec.js` acceptance 4 |
| Answer service failure → contact form, failure logged | Pass | `apps/web/e2e/acceptance.spec.js` |
| Monthly cap → contact form, cap logged | Pass | `acceptance.spec.js` |
| Contact form → one lead for the right business, staff alerted | Pass | `widget.test.js` "contact form from the widget" |
| Refuses other websites, unknown keys, bad input | Pass | `widget.spec.js`, `widget.test.js` |
| One business cannot see another's leads | Pass | `apps/api/test/dashboards.test.js`, `apps/web/e2e/leads.spec.js` |
| On a real customer website, with real email | **Not run yet** | see section 12 |

Full matrix: `docs/acceptance-matrix.md` (row 6).

---

## 12. Known gaps before real customers

| Gap | Effect today | Plan |
|---|---|---|
| The API is not hosted | The Vercel link shows the website, but the chat, forms and dashboard work only locally | `docs/api-hosting-plan.md` |
| No email provider | Staff alerts are recorded but not emailed | Choose a provider (shared decision) |
| Not yet installed on a real website | Only tested on the sample client site | Pilot, `docs/agents/website-lead-desk.md` |
| Answer matching is by shared words, with no AI model | Reliable and safe (approved answers only), but a question worded very differently from the FAQ may go to a person instead of being answered. The site describes it as an "intelligent website assistant". | Optional later: let an AI model choose among the approved FAQs, still never writing its own answers |
| Retention periods not decided | Not stated on the site | Management decision |
| No online payment or cancellation flow | Billing is confirmed by Deskavo directly | Blocker B-2 in the acceptance matrix |

Go-live steps: `docs/agents/website-lead-desk.md`.

---

## 13. Questions customers ask

**What does the chat answer?** Only your approved FAQs, up to 25 on this plan.

**What happens with price or availability questions?** The chat hands them to your team and asks for the visitor's contact details.

**What if the chat is unavailable?** Visitors see a contact form, so the lead still reaches you.

**What happens after 200 chats in a month?** Visitors see a contact form instead of AI replies. Nothing is charged automatically, and you are alerted at 80%.

**Is it clear the replies are from an AI?** Yes. Every reply carries an AI label, the chat header says "AI assistant", and the first message says it is an AI.

**Can we change the answers?** Yes. Request changes from your business page; Deskavo approves them and the chat uses the new version.

**Do you keep the chat conversations?** No. Only the details a visitor sends through the contact form are kept, as a lead.

**Can it book appointments?** No. Booking and availability questions go to your team.
