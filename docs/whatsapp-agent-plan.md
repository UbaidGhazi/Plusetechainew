# Plan: the Deskavo agent on WhatsApp

**Goal:** the same agent that runs in the website chat (answers from Deskavo's approved pages with
Gemini, small talk, plans overview, "Book a demo / Book an appointment" after each answer, demo and
appointment requests that become leads, lead email, usage and admin insights) also answers on a
**WhatsApp number**. Built one part at a time; each part waits for approval, as before.

## Read this first: two different things

| | A. Deskavo's own WhatsApp number | B. An AI WhatsApp product for customers |
|---|---|---|
| What | Prospects message **Deskavo** on WhatsApp and the agent answers about Deskavo, exactly like the website chat | Deskavo's **customers** get an AI that answers **their** WhatsApp customers |
| Fits today's promises? | Yes: it is Deskavo's own channel | **No.** The live WhatsApp Lead Desk page says: "Replies on its own: this is not a WhatsApp chatbot", "Reads or stores your WhatsApp messages" (never), "Is anything sent through the WhatsApp API? No". Selling B needs a new plan, new page wording and management approval |
| Effort | Parts 0 to 7 below | Part 8 below, after A works |

**This plan builds A first**, then B as a separate decision. The current C$39 WhatsApp Lead Desk
(saved replies in the customer's own app, no API) stays as it is.

## What WhatsApp changes compared with the website

- **Meta's WhatsApp Business Platform (Cloud API)** is the only allowed way to answer automatically.
  It needs a Meta business account, a Meta app, and a phone number that is **not** used in the
  WhatsApp app (a new number, or one moved over). Business verification raises sending limits.
- **Meta allows business assistants, not general chatbots.** From 15 January 2026 general-purpose AI
  chatbots are banned from the Business Platform; assistants for one business's support and sales
  are allowed. Deskavo's agent only answers about Deskavo, refuses everything else and hands off to
  a person, so it fits. Keep it that way.
- **24-hour window.** Free-form replies are allowed only within 24 hours of the person's last
  message. After that only approved message templates can be sent. The agent only ever replies, so
  it stays inside the window; staff follow up by email or phone (or a template, later).
- **Cost per reply.** Incoming messages are free. From 1 October 2026 Meta charges per message for
  replies (a monthly free allowance of service messages is reported, about 1,000 per number; confirm
  in Meta's rate card for Canada). Plus Gemini, as today. **Needs Babatunde's approval** and a
  monthly cap.
- **Buttons.** WhatsApp has up to 3 reply buttons per message (titles up to 20 characters): "Book a
  demo" and "Book appointment" fit. Links are plain text in the message, or a "View pricing" link
  button.
- **The visitor's phone number is known** (it is their WhatsApp number), so the contact flow can
  offer "Use this WhatsApp number" instead of asking for one, with consent as before.
- **Webhooks need a public HTTPS address.** Local development uses a simulator; a real test needs
  the hosted API (`docs/api-hosting-plan.md`) or a temporary tunnel.
- **Messages are stored** (as the website chats are, deleted after 30 days). The privacy section
  must say so for WhatsApp too.

## Part 0: Decisions and accounts (you and Babatunde; no code)

1. Approve A (Deskavo's own number) and its costs: Meta per-reply charges, Gemini, hosting.
2. Choose the phone number for Deskavo's WhatsApp (a new Canadian number is simplest).
3. Create the Meta business account and app; add WhatsApp; start business verification; set the
   display name "Deskavo". Meta's free **test number** (messages up to 5 verified phones) is enough
   for Parts 1 to 6 while verification runs.
4. Make a **permanent access token** (system user), and note the phone number ID, the app secret and
   a webhook verify token. These go in `.env` only (server side), never in chat or code:
   `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`.
5. Decide the monthly cap of WhatsApp replies (for example 1,000, inside the free allowance).

## Part 1: One agent, many channels (refactor, no WhatsApp yet)

- `agent_chats` gets `channel` (`web_chat` or `whatsapp`) and, for WhatsApp, `contact_key`: a keyed
  hash of the WhatsApp number (never the number itself), so one person keeps one chat.
- The agent's reply stays channel-neutral (`{ kind, text, action, link, offer }`); each channel turns
  it into its own format. The graph gets the channel, so answers can be shorter on WhatsApp.
- Usage counts per channel (`chat_session` / `ai_reply` with `channel_kind` `whatsapp`; the
  `usage_events` and `channels` kinds get `whatsapp`, by migration).
- Tests: every website test still passes; the same conversation works with `channel: 'whatsapp'`.

## Part 2: The WhatsApp connection (adapter)

- `GET /api/whatsapp/webhook`: Meta's verification (`hub.verify_token`, returns `hub.challenge`).
- `POST /api/whatsapp/webhook`: checks the `X-Hub-Signature-256` signature against the raw body with
  the app secret (refused otherwise), saves each incoming message once (`whatsapp_inbound`, unique
  on Meta's message id, since Meta resends), answers 200 at once, and processes it in the background.
- Processing: the message goes to the agent (Meta's message id becomes the agent's `messageId`, so
  a resend never answers twice); the reply goes to `whatsapp_outbound` and is sent with retries
  (Graph API `/{phone-number-id}/messages`, token in the header). Delivery statuses
  (sent, delivered, read, failed) are recorded; failures reach the admin page, as lead emails do.
- A **simulator** (like the voice simulator) sends signed fake webhooks and records what would be
  sent, so every test runs without Meta. No network in tests.
- Logs hold ids and error codes only: no numbers, no message text.

## Part 3: The conversation on WhatsApp

- Reply format: plain text with WhatsApp's own formatting, at most 4,096 characters; the
  "Book a demo / Book appointment" offer as **reply buttons**; a page link written out
  (`https://deskavo.ca/pricing`) or a "View pricing" link button.
- Button taps come back as button ids and become the same messages the website buttons send.
- First message of a chat: a short greeting that says it is Deskavo's AI assistant and a person
  follows up (AI disclosure, as the website does).
- Contact flow: "Can the team reach you on this WhatsApp number?" (Yes / Use another), then the
  same steps as the website (name, day and time for an appointment, business, consent).
- Voice notes, pictures, documents, locations: a polite reply that it can read text only, and the
  offer to book a demo. Nothing is downloaded or stored.
- "STOP" or "unsubscribe": the agent stops replying to that number until the person writes again.
- French works as on the website.
- Rate limit per number (for example 20 messages a minute) and the daily AI cap, shared with the website.

## Part 4: Leads, email, usage and admin

- Requests become leads with channel `whatsapp` (already allowed in the leads table), the WhatsApp
  number as the phone, and "Asked in WhatsApp" in the summary; staff alerts and the Part 7 lead
  email work unchanged.
- The admin Website agent page becomes **Agent**, with a channel filter (All, Website, WhatsApp):
  chats, answered, handed to a person, requests, unanswered questions to approve.
- Deskavo's owner dashboard and the admin tenant page show the WhatsApp channel and its monthly
  usage against the cap; at 80% the usual warning; at the cap the agent sends one line with the
  demo form link and stops answering until the next cycle.

## Part 5: Gemini on WhatsApp

- The same Gemini answers and checks; the prompt is told the channel ("WhatsApp: short, no
  markdown tables"). Small talk, follow-ups and the booking offer as on the website.
- Tests with the fake model; one live check with real Gemini.

## Part 6: Live test on a real phone

- Point Meta's test number webhook at the hosted staging API (or a tunnel for one session).
- Script on a real phone: hi, how are you, plans, what is Deskavo, a price, a follow-up, a question
  it must not answer, Book an appointment button through to consent, a voice note, STOP, then
  write again. Check: replies and buttons, the lead in the dashboards, the lead email, usage, the
  admin page, nothing in the logs but ids.
- Then clean the test data, as before.

## Part 7: Go live on Deskavo's number

- Needs: hosting done, Meta verification approved, the real number registered, Babatunde's go.
- "Chat on WhatsApp" on the website: a `wa.me` link with a prefilled message, next to the web chat,
  plus a QR code for print. Privacy section updated (WhatsApp messages stored 30 days, sent to Meta
  and to Google Gemini).
- Watch two weeks: replies, failed sends, cost against the cap, unanswered questions.

## Part 8 (separate decision): offer it to customers

Only after A has run well. Needs management approval because it changes the WhatsApp Lead Desk
promises.
- A new plan (for example "WhatsApp AI Lead Desk") with its own price, setup, monthly reply cap and
  page wording; the C$39 no-API plan stays.
- Customers connect their own number through Meta's **Embedded Signup** (they own the account; no
  codes shared), or Deskavo provides a number.
- Each business's agent answers only from **that business's** approved FAQs (the knowledge is
  already per business), with the same refusals and handoffs.
- Per-business usage, cap, billing and the launch gate, as for the website widget.

## Order, what it needs, and who

| Part | Needs | Who |
|---|---|---|
| 0 Decisions and accounts | Approval of costs; Meta account | You and Babatunde |
| 1 Multi-channel core | Nothing | Me |
| 2 WhatsApp adapter + simulator | Nothing (tests use the simulator) | Me |
| 3 WhatsApp conversation | Nothing | Me |
| 4 Leads, email, usage, admin | Nothing | Me |
| 5 Gemini on WhatsApp | Gemini already on | Me |
| 6 Real phone test | Part 0 done; staging host or tunnel | Me (code), you (the phone) |
| 7 Go live | Hosting, Meta verification, approval | You, Babatunde, me |
| 8 Customers | Management decision | Later |

Parts 1 to 5 can be built and fully tested now, before any Meta account exists.

## Done means

On a real phone, a person who messages Deskavo's WhatsApp gets the same answers as the website
chat, can book a demo or an appointment with buttons, and the request appears as a WhatsApp lead
with an email to the lead address; usage and cost stay under the cap; the admin page shows the
WhatsApp chats; nothing personal is in the logs.

Sources checked on 15 December 2026: Meta's WhatsApp Business Platform pricing pages and reports of
the January 2026 general-purpose chatbot policy. Confirm both in Part 0, as Meta changes them often.
