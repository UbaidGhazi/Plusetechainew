# Website agent

Deskavo's own website agent: it answers visitors' questions about Deskavo, recommends a plan, and
turns interested visitors into demo requests for the sales team. It runs on the same engine that
Website Lead Desk will sell to businesses, with Deskavo (Pulse Tech AI Sales) as its first business.

Built one step at a time; each step waited for approval before the next. All eight are built. Before
it goes live anywhere but local development, see "Before launch" at the end.

**Files at a glance.** `apps/api/src/agent/`: `graph.js` (the conversation), `rules.js`, `advisor.js`,
`contact.js`, `knowledge.js` (approved knowledge and search), `store.js` (saved chats), `outbox.js`
(requests to leads), `insights.js`, `models.js` (AI switch), `agent.js` (puts them together). Routes:
`apps/api/src/routes/agentChat.js` (public chat), `agentAdmin.js` (admins). Site chat:
`apps/web/src/features/assistant/`. Admin screen: `apps/web/src/pages/admin/Agent.jsx`.

| Step | What | Status |
|---|---|---|
| 1 | Foundation: LangGraph.js, pgvector, saved chats, AI switch | Built |
| 2 | Knowledge and search | Built |
| 3 | The graph and guardrails | Built |
| 4 | Plan advisor | Built |
| 5 | Demo requests and handoff | Built |
| 6 | Widget and demos on the site | Built |
| 7 | Admin insights | Built |
| 8 | Tests, browser run, checks | Built |

## Step 1: foundation

**Packages.** `@langchain/langgraph` and `@langchain/core` in `apps/api`; `@electric-sql/pglite-pgvector`
in `packages/db`, so local PGlite has the same `vector` type as real Postgres and Supabase.

**Tables (migration 012_site_agent.sql).**

| Table | Holds |
|---|---|
| `agent_chats` | One chat: its business, language, saved graph state, message count, and when it is deleted |
| `agent_messages` | Each visitor message (by its message ID) and the reply it got |
| `agent_outbox` | Work handed to the team (demo request, talk to a person, notify me), delivered as a lead with retries |

**Saved chats (`apps/api/src/agent/store.js`).** Chats live in Postgres, so they survive a restart and
work on several servers. A turn reads the chat, runs the graph outside any database lock, then saves
the message, reply, new state and outbox work in one transaction.
- The same message ID again returns the saved reply; the same ID with other text is refused.
- If another message was saved while this one was being answered, this one is refused as busy
  instead of overwriting the state.
- Limits: 30 messages per chat; a chat closes after 30 minutes without a message.
- Privacy: chats, messages and outbox rows are deleted after 30 days (`purgeExpired`).

The graph's state is kept in `agent_chats.state` rather than in a LangGraph checkpointer, so it works
the same on PGlite and Postgres and is deleted with the chat.

**AI switch (`apps/api/src/agent/models.js`).**

| `SITE_AGENT_AI` | Chat model | Embeddings |
|---|---|---|
| `local` (default) | none: answers come from approved text only | local word vectors (no service, no cost) |
| `gemini` | Gemini, with output checked against a schema | Gemini embeddings, 768 numbers |

Gemini needs `GEMINI_API_KEY` as well, and approvals #3 and #4 before real use. Setting only
`GEMINI_API_KEY` keeps the agent local: the existing site assistant's key does not switch the agent on.
The visitor's text goes to the model only as data, never inside the instructions.

**Tests.** `apps/api/test/agent-foundation.test.js`: vector search in PGlite, local embeddings, a
LangGraph turn saved and continued after a restart, one reply per message ID, refused parallel
overwrite, outbox once per kind, business isolation, idle and message limits, deletion after 30
days, the AI switch, and the Gemini request shape (key in a header, schema-checked output).

## Step 2: knowledge and search

**Where the knowledge comes from.** `siteKnowledgeItems()` in `packages/shared/siteKnowledge.js`: one
passage per plan (price, setup, what is included, what happens at the limit, "coming soon"), a short
overview of all plans, the "About Deskavo" facts and the site's approved answers. Prices come from
`PLANS`, the same list as the pricing page, and each passage carries the page to show with it
(`/solutions/ai-receptionist`, `/pricing`). Admins can add extra approved answers to a draft.

**Tables (migration 013_agent_knowledge.sql).**

| Table | Holds |
|---|---|
| `agent_knowledge_versions` | Each version of a business's knowledge: draft, published (at most one) or retired; who approved it and when; which embeddings made it |
| `agent_passages` | The passages: source key, kind, title, text, page, its embedding (768 numbers), and its words for word search |

**Approval.** A new version starts as a draft and is never searched. An admin approves it; it becomes
the published version, the previous one is retired, and the approval goes in the activity log. An
edited answer works as soon as it is approved: there is nothing to retrain.

**Never in the knowledge.** A draft is refused if any text contains the private founding offer or
something that looks like a secret (an API key, a password).

**Search (`apps/api/src/agent/knowledge.js`).** Only the business's published version, filtered by
business in the SQL query. Two searches are merged by rank (reciprocal rank fusion):
- vector search on the embeddings (`<=>`, pgvector);
- word search (Postgres full text), where title words count more and shorter passages rank higher.
A question that names a passage's title gives that passage a bonus, and a price question also looks
for the words plan passages use for prices. If the AI switch changed since the knowledge was approved,
the vector search is skipped and word search answers until a new version is approved.

**Admin endpoints (`apps/api/src/routes/agentAdmin.js`), admins only.**

| Endpoint | Does |
|---|---|
| `GET /api/admin/agent/knowledge` | Versions, and the passages of the draft and the live version |
| `POST /api/admin/agent/knowledge/drafts` | A new draft from the site's facts, plus `extra` approved answers |
| `POST /api/admin/agent/knowledge/:version/publish` | Approve a draft |
| `GET /api/admin/agent/search?q=` | Try a search against the live knowledge |

The admin screen for these is `/admin/agent` (step 7). In local development the API publishes the site's facts as
version 1 the first time it starts; with `DATABASE_URL` an admin must approve a draft.

**Not yet:** French passages. The site's facts are in English only; French wording needs to be written
and approved before it is added (`locale: 'fr'` is ready in the tables).

**Tests.** `apps/api/test/agent-knowledge.test.js`: prices from the pricing list, no founding offer,
drafts never searched, the right plan first for price questions about all 8 plans (two phrasings each)
and for 7 other questions, no passages from another business, edits live on approval, refused text,
the AI-switch fallback, local first-start publishing, and the admin endpoints (admins only, approval
logged, readable errors).

## Step 3: the graph and guardrails

**One LangGraph run per visitor message (`apps/api/src/agent/graph.js`).**

| Node | Does |
|---|---|
| guard | Detects English or French, then the fixed rules: attempts to change the agent's rules, payment details, discounts and deals, account actions, legal/medical/tax/financial advice, other companies, asking for a person or a demo, greetings. These answer the same way every time, with no search and no AI |
| retrieve | Searches the business's published knowledge. A short follow-up ("and the setup fee?") is searched with the last topic |
| compose | With AI: one call that must answer only from the passages and cite them. Without AI (the default), or if the call fails, or past the daily cap: the best passage's approved text, if the search is confident |
| verify | Every AI answer is checked: it cites passages it was given, every number appears in them, no founding offer, no discount, promise, link or email the passages don't contain. If the search was unsure, a second AI call must confirm the answer. A failed check falls back to the approved text or a handoff |
| finish | The reply: kind, text, button (demo, pricing, sign in), page link, the passages used, and whether it came from a rule, approved text or the AI |

**Never guesses.** If nothing approved answers the question, the visitor is offered a person (a demo
request) instead. "Confident" means most of the question's own words are in the best passage.

**Rules (`apps/api/src/agent/rules.js`)** answer in English or French. Approved text is English only
for now; a French visitor sees it with a note saying so.

**Daily AI cap (migration 014_agent_ai_usage.sql).** AI calls are counted per business per day (default
500). Past the cap the agent keeps answering from approved text.

**The runner (`apps/api/src/agent/agent.js`)** ties the graph to saved chats: one reply per message ID
(a repeat costs no AI call), message and idle limits from step 1.


**Tests.** `apps/api/test/agent-graph.test.js` (36): approved answers with their page and button, no
guessing on 4 unknown questions, follow-ups, 12 fixed rules without any AI call, ordinary questions
not mistaken for rules, French, AI answers with a wrong price, the founding offer, a discount, a link,
a promise or an unknown citation replaced, AI failure, the second check, the daily cap, repeats.

## Step 4: plan advisor

**"Which plan is right for me?"** (`apps/api/src/agent/advisor.js`, the `advise` node in the graph)
starts a few short questions, with no AI, so the same answers always give the same plan:

1. Where do customers reach you: phone calls, the website, WhatsApp (one or more)?
2. If phone: about how many call minutes a month ("not sure" is fine).
3. If website: about how many chats or form messages a month.

Questions the visitor already answered ("Which plan is best? We only use WhatsApp.") are skipped.

| Channels | Recommended |
|---|---|
| Phone | AI Receptionist |
| Website | Website Lead Desk |
| Phone and website | Unified Lead Desk, with what the two plans cost apart |
| WhatsApp | WhatsApp Lead Desk, or added to the plan above |
| Reviews, booking page, social posts | The coming-soon plans by name ("cannot be ordered yet"), and a demo |

Names, prices and limits come from `PLANS`, the pricing page's list. When the visitor's numbers are
above a plan's allowance, the reply says so and leaves the options to the team in the demo: it never
invents a price. Coming-soon plans are never recommended.

Asking something else, or asking for a person, ends the advisor; the question is answered as usual.
The recommendation is saved with the chat (`state.recommendation`) for the demo request in step 5.
Questions and answers are in English and French (plan limits stay in English).

**Tests.** `apps/api/test/agent-advisor.test.js` (24): when it starts and when it does not, each
recommendation with its price and limits from the list, the cost of two plans apart, WhatsApp added,
use above the allowance, no coming-soon plan or founding offer, the full conversation saved for the
demo request, skipped questions, asking again, leaving the advisor, needs not covered yet, French, and
no AI call.

## Step 5: demo requests and handoff

**In the chat (`apps/api/src/agent/contact.js`, the `contact` node).** "Book a demo", "talk to a
person", or "yes" after a reply that offered a demo starts it. The agent asks one thing at a time:

1. name;
2. an email or phone number (checked with the same rules as the inquiry form);
3. the business name, or "skip";
4. consent: "May the Deskavo team contact you at ... about this request?"

Only a yes saves the request. "No" or "cancel" sends nothing and drops the details from the chat's
state. A question in between is answered and ends the request; a card number is refused, never taken
as a phone number. One demo request and one "talk to a person" per chat.

**The lead (`apps/api/src/agent/outbox.js`).** The request is saved in `agent_outbox` in the same
transaction as the chat turn, then delivered right away (and by a 30-second timer in the server):

- one lead in the business's dashboard: channel chat, status new, "Book the demo" (or "Reply to chat
  request"), due the next business day;
- its request text is a summary: what the visitor asked for, the business, the advisor's recommended
  plan and numbers, the topics asked about, and their last few questions (never their contact details
  twice);
- the business's staff get the usual new-lead alert, and the activity log records `lead.created` with
  `source: website_agent` and `consent: true`;
- exactly one lead: the outbox row's id is the lead's idempotency key, so a retry finds the lead;
- failures are retried after 1 minute, 5 minutes, 30 minutes and 2 hours; then the request waits in
  `review` and the activity log has `agent.request_failed` (error) for the admin. Logs carry ids and
  error codes only, no contact details.

**Tests.** `apps/api/test/agent-requests.test.js` (12): the four questions and nothing before consent,
phone and "skip", asking again, "no" and "cancel", "yes" after an offer, a card number, a question in
between, one request per kind, the lead with its summary, alert and log, no second lead on retry,
retries then review, and the summary's length.

## Step 6: on Deskavo's site

**Endpoint (`apps/api/src/routes/agentChat.js`).** `POST /api/agent/messages` with
`{ chatId?, messageId, text }`, public, 30 messages a minute per IP, Deskavo's own pages only (the
usual Origin check). The business is the server's (`INQUIRY_BUSINESS_ID`), never the browser's: extra
fields are refused. Without a chat id, or when the chat has ended, a new chat starts and its id comes
back. French chats start from the browser's language. Answers `{ state: 'ok', chatId, reply }`,
`{ state: 'limit', chatId }`, or 409 when the same message ID arrives with other text.

**The chat on the site (`apps/web/src/features/assistant`).** The round button on the public pages now
talks to the agent. Under a reply it shows the agent's button (View pricing, Sign in, or Request a
demo, which asks for the demo in the chat instead of leaving the page) and a "Read more" link to the
passage's page (site pages only). When the API isn't there (the static site), the browser falls back to
the approved answers as before.

**Server timers.** Demo requests are delivered every 30 seconds, and chats are deleted 30 days after
their last message (checked hourly).

The old `POST /api/assistant/chat` (the Gemini assistant from before) is still in the API but the site
no longer calls it; it can be removed once the agent's AI is approved.

**Tests.** `apps/api/test/agent-chat.test.js` (9): a chat across messages, the business from the
server, a demo request to a lead, repeats, ended chats, French, bad input, other sites, the rate
limit. `apps/web/src/features/assistant/assistant.test.jsx`: the chat id kept between messages, the
button and page link, the in-chat demo button, links to other sites dropped.

## Step 7: admin insights

**Screen: `/admin/agent` ("Website agent" in the admin menu).** For the last 7 or 30 days:

- chats (and how many ended in a request), the share of questions answered, questions handed to a
  person, and demo and "talk to a person" requests;
- **questions it couldn't answer**, in the visitors' words with how often they were asked; each has
  "Add an answer", which puts an approved answer in a new draft;
- **requests waiting for review** (ones that could not become leads after every retry), with Retry;
- the most-used answers, plan recommendations and AI calls;
- **approved knowledge**: the live version, a draft waiting for approval with "Approve draft", the
  added answers (add, edit, remove; each change makes a new draft that keeps the others), and a search
  box to try a question against the live knowledge.

Nothing an admin changes reaches visitors until the draft is approved.

**Endpoints (`apps/api/src/routes/agentAdmin.js`, admins only).**

| Endpoint | Does |
|---|---|
| `GET /api/admin/agent/insights?days=7\|30` | The numbers above (`apps/api/src/agent/insights.js`). No contact details |
| `POST /api/admin/agent/requests/:id/retry` | Sends a request waiting for review again; logged as `agent.request_retried` |
| `GET /api/admin/agent/knowledge` | Now also `answers`: the added answers of the live version and the draft, ready to edit |

The unanswered questions are the visitors' own words, so they are for admins only and are deleted with
the chats after 30 days.

**Tests.** `apps/api/test/agent-insights.test.js` (6): admins only, the counts from real chats, no
contact details, the period, review and retry (lead made, logged, not twice), added answers back
for editing and live after approval, long answers put back together.
`apps/web/src/features/admin/agentPage.test.jsx` (5): the numbers and menu link, the period, retry,
answering a question into a draft that keeps the other answers and approving it, removing an answer.

## Step 8: tests, browser run, checks

**Evaluation set (`apps/api/test/agent-eval.test.js`).** Realistic visitor messages, each with what a
good reply is, run through the whole agent: prices (every plan, from the pricing list), product
questions, questions with no approved answer (handed to a person, never guessed), every rule
(instruction attacks, discounts, card numbers, accounts, advice, competitors, greetings), the advisor,
demo requests, and French. Then a safety sweep over every reply: no founding offer, only prices from
the pricing list, no links off the site, no request for payment or health details, no promised
booking. When a visitor question goes wrong, add it here so it stays fixed.

**Test files.** `agent-foundation`, `agent-knowledge`, `agent-graph`, `agent-advisor`,
`agent-requests`, `agent-chat`, `agent-insights`, `agent-eval` in `apps/api/test/`;
`assistant.test.jsx` and `agentPage.test.jsx` in the web app; `e2e/assistant.spec.js` and the admin
browser tests (keyboard and accessibility checks on every admin screen, including this one).

## Before launch

The agent works in local development today with no AI: it answers from approved text, recommends
plans, and takes demo requests. Before it is public:

1. **Approval to launch** from management (no public launch without it).
2. **Knowledge on the real database.** With `DATABASE_URL` set, nothing is published automatically:
   an admin opens `/admin/agent`, makes a draft and approves it. Until then every question goes to a
   person. Supabase has pgvector; migration 012 turns it on (`create extension if not exists vector`).
3. **Email provider** (needs approval). Demo requests already become leads with staff alerts, but no
   alert email is sent until a provider is chosen.
4. **Turning the AI on (approvals #3 and #4).** Set `SITE_AGENT_AI=gemini` and `GEMINI_API_KEY` on the
   server only; optionally `GEMINI_EMBEDDING_MODEL`. Then make and approve a new knowledge version, so
   its passages are embedded with Gemini (until then search uses words only). Every AI answer is still
   checked against the approved passages; the daily cap is 500 AI calls (`createSiteAgent`
   `dailyAiCalls`). The privacy note in the chat already says replies may be written by Google Gemini.
5. **French answers.** Rules, the advisor and the demo request speak French; approved answers are
   English only, with a note. French passages need French wording written and approved.
6. **Remove the old assistant route** (`POST /api/assistant/chat`): the site no longer calls it.
7. **Rate limit behind a proxy.** Limits are per IP: set `TRUST_PROXY` correctly on the host so the
   visitor's IP is used, not the proxy's. `AGENT_RATE_LIMIT_MAX` (default 30 a minute) changes it.

## Usage and the admin panel

Deskavo's own account shows in the admin panel like any business: Overview counts it, Tenants lists
it with its plan, and Usage shows its website chats against the plan's chat sessions. Each agent chat
counts as one chat session when it gets its first answer, and each answer as one reply
(`usage_events`, `web_chat`; a repeated message counts once). Counting never stops the chat on
Deskavo's own site. Deskavo's account page (`/admin/tenants/:id?tab=agent`) has a Website agent tab
with the last 30 days and links to the full screen and the leads.

## What the agent knows (all of Deskavo's public pages)

The knowledge is built from the same files the website shows, so an answer always matches the page:
`packages/shared/siteCopy/landing.js` (the landing and pricing pages) and
`packages/shared/siteCopy/solutions.js` (the three product pages). The website imports them through
`apps/web/src/features/landing/content.js` and `apps/web/src/features/solutions/content.js`; change the
wording in `siteCopy`. Prices and allowances still come from `packages/shared/plans.js`.

`siteKnowledgeItems()` (`packages/shared/siteKnowledge.js`) makes about 80 passages:

| Sources | From |
|---|---|
| `plan:*`, `pricing:overview` | Each plan's price, allowance, what it does and its limit |
| `page:home`, `page:how`, `page:agents`, `page:dashboard`, `page:why`, `page:industries`, `page:demos`, `page:demo-request` | The landing page sections |
| `page:compare`, `page:limits` | The pricing page: which plan does what, what happens at each limit |
| `policy:your-data`, `policy:support`, `policy:billing` | Trust and support: privacy, support, plans and billing |
| `faq:site:*` | The landing page FAQ |
| `product:<page>:does`, `:how`, `:setup`, `:faq:*` | Each product page: what it does and never does, how it works, setup and training, its questions |
| `about:*`, `faq:*` | The assistant's own facts and FAQ |
| `custom:*` | Answers an admin added in `/admin/agent` |

Search keeps a third list of passages whose title the question names, so a plan's price passage is
found even when product pages repeat the plan's name. A product page passage leads only when the
question names that product ("WhatsApp", "receptionist"); otherwise the general answer leads.

**Local development** publishes a new version on start whenever the pages' wording changed, keeping the
added answers. **On a real database** nothing is published automatically: an admin approves a draft in
`/admin/agent` (Add an answer or any change makes a draft from the current pages).

The evaluation set (`apps/api/test/agent-eval.test.js`) has questions only these pages answer, and
`agent-knowledge.test.js` checks every FAQ, product page and trust point is in the knowledge.


## Small talk, the booking offer and appointments (Part 4)

**Small talk** is answered by fixed rules (`apps/api/src/agent/rules.js`), in English or French, with no
search or AI: greetings, "how are you", "what are you doing / what can you do", thanks and goodbye.

**Questions about Deskavo as a whole** always get one known passage (`TOPICS` in `graph.js`):
"tell me about the plans", "what plans do you have" get `pricing:overview` (every plan and price);
"what is Deskavo", "what do you offer" get `faq:1`. A question that names one plan still gets that plan.

**The booking offer.** After answers and small talk, the reply carries
`offer: { text, buttons: [{ label, say }] }`: "Would you like to book a free demo, or an appointment with
our team?" with **Book a demo** and **Book an appointment**. A button sends its `say` text as the
visitor's next message. There is no offer while details are being collected, after a refusal or a
goodbye, or once the visitor has sent a request in this chat. "Yes" after an offer starts a demo request.

**Appointments.** "I'd like to book an appointment" (not "Can the AI book appointments?", which is a
question about the product) asks for the name, an email or phone, **the day and time that suit the
visitor**, the business and consent. The request becomes a lead (outbox kind `appointment`, migration
`015_agent_appointments.sql`) with "Preferred time: … (not confirmed yet)" in its request and the
next step "Confirm the appointment time". The chat never says a time is booked: the team confirms it.
Booking straight into a calendar needs a calendar provider, which needs approval first.

## Gemini for every answer (Part 5)

With `SITE_AGENT_AI=gemini` and `GEMINI_API_KEY` in `.env` (server only, never `VITE_`), Gemini:

- **writes every answer** from the passages the search found, and must cite them. Each answer is
  checked (cited passages, every number, no offers, promises or links); anything that fails falls
  back to the approved text or a person.
- **writes the small talk** (greetings, "how are you", thanks, goodbye, "who are you"), with the fixed
  text as its example. A reply with a number, a price, a link, an offer or a request for personal
  details is dropped for the fixed text.
- **sees the last question and answer**, so "and the setup fee?" is understood.
- **makes the search vectors** (`gemini-embedding-001`, 768 numbers). On the first start after the
  switch, local development makes the knowledge again with them; on a real database an admin approves
  a new draft (until then, word search answers).

Never sent to the AI: refusals, payment details, discounts, account actions, comparisons, the
contact details being collected, and the plan advisor's questions. These stay fixed text.

At most `dailyAiCalls` (500) AI calls a day per agent; after that, and whenever Gemini fails, the
agent answers without AI. Visitors are told replies may be written by AI (Google Gemini).

## Lead details by email (Part 7)

Each new booking is emailed to the one address in `LEAD_ALERT_EMAIL` (`.env`, never in code):
demo requests, appointment requests and "talk to a person" from the website chat, and the landing
page's demo form (Deskavo's own business only). The email has the reference, name, email, phone,
business, the request (with the preferred time for an appointment), the next step, the due date and
an "Open the lead" link.

- **Reliable:** the email job is saved in the same transaction as the lead (`lead_emails`, migration
  `016_lead_emails.sql`), sent right after, and retried after 1, 5 and 30 minutes. After 4 failed
  attempts it stops, and the activity log says `lead_email.failed`. The lead is never affected.
- **Private:** the address and the lead's details go only into the email; logs and the table hold
  ids, kinds and short error codes.
- **Gmail:** set `SMTP_USER` (the Gmail address) and `SMTP_PASS` (an app password: Google account >
  Security > 2-Step Verification > App passwords). Spaces in the app password are ignored.
- **Local preview:** without them, local development saves each email as an `.eml` file in
  `.data/mail-preview` (open it with any mail app). Production without them sends nothing and warns.
- The API logs which mode it is in at start: "Lead emails: ...".
