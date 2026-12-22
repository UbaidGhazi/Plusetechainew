# Plan: Deskavo AI Receptionist (voice agent)

Deskavo's own phone receptionist, for **Deskavo by Pulse Tech AI**. Callers talk to it in real time;
it answers questions about Deskavo, suggests a plan, takes demo requests, transfers to the team,
takes messages after hours, and logs every call in the Deskavo dashboard.

- **Acceptance testing:** 22 December 2026. **Client demos:** from 23 December 2026.
- **Approach:** hybrid (option C). Deepgram Voice Agent + Gemini run the conversation; a LangGraph
  action graph runs every action and the after-call summary.
- Replaces the delivery approach in `docs/voice-agent-plan.md` (Render, own pipeline). The safety
  rules and the existing simulated voice routes from Section 9 stay.

## 1. What the agent does

| # | Skill | What happens |
|---|---|---|
| 1 | Answers questions | What Deskavo is, the live products and prices, setup, coming-soon products. Approved information only. |
| 2 | Suggests a plan | Asks which channels and how many calls or chats, then `advisor.js` picks the plan and the reason. |
| 3 | Takes a demo request | Name, business, phone or email, preferred time (checked by `checkWhen`). Becomes a demo request lead. The team confirms; the agent never does. |
| 4 | Talk to a person | In opening hours, Twilio rings the team phone and connects the caller. |
| 5 | No answer | After about 20 seconds with no answer, the caller returns to the agent, which takes callback details. |
| 6 | After hours | Says when the team is back and takes a message. |
| 7 | Logging | Every call ends as a lead in the Deskavo dashboard with a summary, the next step and a staff alert. |

### Example call

```
Agent:  Hello, thanks for calling Deskavo by Pulse Tech AI. I'm Deskavo's AI receptionist.
        How can I help you today?
Caller: How much is the WhatsApp one?
Agent:  The WhatsApp Lead Desk is 39 Canadian dollars a month. Would you like to book a free demo?
Caller: Yes, Tuesday at 3.
Agent:  Sure. May I have your name? ... And your business name? ... The best number to reach you?
        I have 416 555 0123, is that right? ... Thanks, Sara. I've noted Tuesday at 3 pm.
        The team will confirm it with you.
```

### Rules (in code and tested)

- Answers only from approved information and `packages/shared/plans.js`. No invented prices, offers,
  discounts or features; coming-soon products are never sold as live.
- Never confirms a booking or a demo time. Requests only; staff confirm.
- Dates checked with `checkWhen`: impossible days (30 February), past times and wrong weekdays are refused.
- Phone numbers are read back to the caller before saving.
- No call audio recorded. No phone numbers or call details in logs; leads are behind sign-in.
- Any failure ends in "please leave a message", never silence.

## 2. System design

### 2.1 Components

```
                         ┌──────────────────────────────────────────────┐
 Caller ── PSTN ──► Twilio number                                        │
                     │  1. POST /api/voice/twilio/incoming  (signed)     │
                     │     ◄── TwiML: <Connect><Stream url=wss://…/voice/stream>
                     │                                                   │
                     │  2. Media Stream (μ-law 8 kHz, both ways)         │
                     ▼                                                   │
 Browser test phone ──► Voice Bridge  (apps/voice, Node, WebSocket)      │
 (admin only, same      │  - Twilio messages ⇄ Deepgram agent messages   │
  Twilio format)        │  - barge-in: Twilio "clear" on user speech     │
                        │  - runs function calls through the API         │
                        ▼                                                │
               Deepgram Voice Agent API (wss)                            │
               ├─ listen: Nova-3 speech-to-text, end of turn             │
               ├─ think:  Gemini 2.5 Flash  (prompt from Deskavo data)   │
               └─ speak:  Aura-2 voice, μ-law 8 kHz                      │
                        │ FunctionCallRequest                            │
                        ▼                                                │
               Deskavo API (apps/api, Fastify)                           │
               ├─ POST /api/voice/agent/action  (signed by the bridge)   │
               │     └─► LangGraph action graph                          │
               ├─ POST /api/voice/agent/ended   (signed)                 │
               │     └─► LangGraph summary graph                         │
               ├─ POST /api/voice/twilio/transfer-result  (signed)       │
               └─ leads, tasks, alerts, plans, checkWhen, advisor        │
                        │                                                │
                        ▼                                                │
               PGlite / Postgres ──► Deskavo dashboard (leads, alerts) ──┘
```

| Component | Where | Job |
|---|---|---|
| Twilio | Vendor | Phone number, call line, media stream, transfer to the team phone |
| Voice Bridge | `apps/voice/src/bridge.js`, `server.js` | Connects the call audio to Deepgram, handles barge-in, forwards function calls to the API |
| Deepgram Voice Agent | Vendor | Hearing, Gemini as the thinker, voice, turn-taking |
| Gemini 2.5 Flash | Vendor (existing key) | Talks; asks for actions; never decides them |
| Agent brain | `apps/api/src/voice/receptionist.js` | Builds the prompt, greeting and function list from Deskavo's approved data and `plans.js` |
| Action graph | `apps/api/src/voice/actionGraph.js` (LangGraph) | Validates, decides and saves every action |
| Summary graph | `apps/api/src/voice/summaryGraph.js` (LangGraph) | Writes the call summary and the next step on the lead |
| Twilio routes | `apps/api/src/routes/voiceTwilio.js` | Incoming call, transfer, transfer result; Twilio signature check |
| Browser test phone | `apps/web/src/features/admin/VoiceTestPage.jsx` | Admin-only microphone test in Twilio's exact format, with a live transcript |

### 2.2 Call flow

```mermaid
sequenceDiagram
    participant C as Caller
    participant T as Twilio
    participant A as Deskavo API
    participant B as Voice Bridge
    participant D as Deepgram Agent
    participant G as LangGraph

    C->>T: dials the number
    T->>A: POST /voice/twilio/incoming (signed)
    A-->>T: TwiML: connect stream to wss://voice.deskavo.ca/voice/stream
    T->>B: media stream opens (callSid)
    B->>A: GET agent settings (signed)
    A-->>B: prompt, greeting, functions
    B->>D: Settings + audio
    D-->>B: greeting audio
    B-->>T: audio to caller
    C->>T: speaks
    T->>B: audio
    B->>D: audio
    D->>B: FunctionCallRequest book_demo(...)
    B->>A: POST /voice/agent/action (signed)
    A->>G: action graph
    G-->>A: result (saved / ask again / refused)
    A-->>B: result
    B->>D: FunctionCallResponse
    D-->>B: reply audio
    B-->>T: audio
    C-->>T: hangs up
    B->>A: POST /voice/agent/ended (transcript)
    A->>G: summary graph -> summary on the lead
```

### 2.3 Action graph (LangGraph)

```
 function call ──► validate ──► decide ──► advise ──► save ──► notify ──► result to the agent
                     │            │          │
                     │            │          └─ suggest_plan only: advisor.js
                     │            └─ hours, transfer allowed, duplicate request, limits
                     └─ required fields, checkWhen date check, phone format
                     (any refusal returns a plain sentence the agent reads to the caller)
```

| Function | Inputs | Result |
|---|---|---|
| `check_hours` | — | Open or closed now, and the next opening time |
| `suggest_plan` | channels, monthly calls, monthly chats | Plan name, price and one-line reason from `advisor.js` |
| `book_demo` | name, business, phone or email, preferred time | Demo request lead; refused date → the reason to read out |
| `take_message` | name, phone, reason | Callback task + staff alert |
| `transfer_to_human` | reason | In hours: transfer started. After hours: offer `take_message` |
| `end_call` | — | Agent says goodbye; Twilio hangs up |

One call never creates two leads: the action graph keys each request on the Twilio call id, and a
repeat updates the same lead. A changed demo time updates the lead's preferred time (checked again).

### 2.4 Transfer

```
 transfer_to_human ─► API: in hours? ── no ──► "The team is away; may I take a message?"
                            │ yes
                            ▼
              Twilio call update: <Dial timeout=20 action=/transfer-result>team phone</Dial>
                            │
             answered ──────┴────── no answer / busy / failed
                │                        │
         caller ⇄ team             /transfer-result ─► back to the stream ─►
                                   agent: "No one is free; may I take your details?"
                                   ─► take_message ─► callback task
```

### 2.5 Failures

| Failure | What the caller hears / what happens |
|---|---|
| Deepgram connection fails or drops | Bridge ends the stream; Twilio plays "Sorry, please leave a message" and records nothing; a missed-call task is created |
| Gemini slow or at its limit | The agent says "I'll have someone call you back" and runs `take_message` |
| Deskavo API unreachable from the bridge | The function returns a fixed sentence; after the call, the bridge retries the summary |
| Bridge down | Twilio fallback URL: fixed message, then hang up; missed-call task from Twilio's status callback |
| Caller silent | After 8 seconds: "Are you still there?"; after 8 more: goodbye |

### 2.6 Security

- The phone number is on Telnyx (`apps/api/src/voice/telnyx.js`); Twilio still works. Telnyx requests are
  checked against its Ed25519 signature with `TELNYX_PUBLIC_KEY`. Setup: `.env.example`.
- Every Twilio request is checked against Twilio's signature (`X-Twilio-Signature`) with the Auth Token.
- The bridge and the API sign their messages to each other with `VOICE_WEBHOOK_SECRET` (existing signing).
- The media stream URL carries a one-time token from the incoming-call route; streams without it are closed.
- Keys live only in `.env` locally and on the server: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`,
  `TWILIO_PHONE_NUMBER`, `DEEPGRAM_API_KEY`, `GEMINI_API_KEY`, `STAFF_TRANSFER_NUMBER`,
  `VOICE_WEBHOOK_SECRET`, `VOICE_PUBLIC_URL`. Never in `VITE_` variables or the repo.
- The browser test phone is admin-only and checked by the API (session + role), not only the route guard.
- No audio stored. Transcripts stay in memory for the summary and are not logged.

### 2.7 Deployment

```
 Internet ──► AWS EC2 t3.small (ca-central-1, Ubuntu)
              ├─ Caddy :443  (automatic HTTPS, voice.deskavo.ca)
              │    ├─ /api/*          ─► API  :3001
              │    └─ /voice/stream   ─► Bridge :3002 (WebSocket)
              ├─ PM2: api, voice  (restart on crash, start on boot)
              └─ Firewall: 80, 443 open; 22 from the owner's IP only
 While testing on a laptop: Cloudflare Tunnel gives a public https/wss address.
```

## 3. Tools

| Tool | Status |
|---|---|
| Twilio (number, calls, transfer) | Trial account ready; upgrade before the demo |
| Deepgram Voice Agent API | US$200 credit; key needed |
| Gemini 2.5 Flash | Key in `.env` (free tier: sample data only, request limits) |
| LangGraph (`@langchain/langgraph`) | Already in the API |
| AWS EC2 + Caddy + PM2 | Account ready |
| Cloudflare Tunnel | To install |

## 4. Build steps

| # | Step | Done when | Needs |
|---|---|---|---|
| 1 | Check Deepgram's Voice Agent docs (settings, audio, Gemini, function calls) | Settings match the docs | — |
| 2 | Voice Bridge: Twilio ⇄ Deepgram, barge-in, function forwarding | Tests pass with fake Twilio and fake Deepgram | — |
| 3 | Agent brain: prompt, greeting, functions from Deskavo data and `plans.js` | Sample questions answered correctly | — |
| 4 | LangGraph action graph and summary graph | Each function tested: saved, refused dates, no duplicates, hours, transfer rules | — |
| 5 | Twilio routes: incoming, transfer, transfer result, signature check | Tests pass with fake signed Twilio requests | — |
| 6 | Browser test phone (admin only) with live transcript | Page works against the bridge | — |
| 7 | Voice testing and tuning | Skills 1–3, 5–7 work by voice | Deepgram key |
| 8 | Connect Twilio through the tunnel; real call and transfer | Real call and transfer work | Twilio keys, number, team phone |
| 9 | Deploy to AWS with HTTPS | Calls work with the laptop off | AWS access, DNS for `voice.deskavo.ca` |
| 10 | Acceptance: upgrade Twilio, test the 6 demo items, call script; lint, tests, build, `check:built` | Demo-ready for 23 December | Twilio upgrade |

Steps 1–6 need no keys. Estimated time: steps 1–6 about 2–3 hours; step 7 about 30 minutes;
step 8 about 20 minutes; steps 9–10 on 21–22 December.

## 5. Tests

- Bridge: fake Twilio stream and fake Deepgram socket: greeting, audio both ways, barge-in clears
  audio, function call round trip, Deepgram drop → fallback, no audio stored.
- Action graph: every function, refused dates (30 February, past, wrong weekday), duplicate call id,
  open and closed hours, transfer allowed and refused, changed demo time updates the lead.
- Summary graph: summary and next step written on the right lead; no lead without caller details.
- Routes: Twilio signature required, stream token required, transfer result paths (answered,
  no answer, busy, failed).
- Prompt: built from `plans.js`; no price in the prompt that is not in `plans.js`.

## 6. Cost

| Item | Cost (CAD) |
|---|---|
| Per call minute (Twilio + Deepgram + Gemini) | about C$0.05–0.10; Deepgram's part from the US$200 credit |
| Twilio number | about C$1.59/month |
| AWS | covered by new-account credits |

## 7. Open questions

1. Team hours for transfers: Mon–Fri, 9 am–6 pm Eastern (default until confirmed).
2. Team phone for transfers (`STAFF_TRANSFER_NUMBER`); verified in Twilio while on trial.
3. Canadian or US number for the demo (a trial account may only offer a US number).

## 8. Not in this plan

Cost report per call, French voice, outbound calls, call recording, real calendar booking,
the healthcare urgent-call rules and the 15-criteria report from `docs/voice-agent-plan.md`.
