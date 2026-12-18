# Plan: live AI voice agent (P0, due 22 Dec 2026)

**Goal:** a real phone number that management and Avivo Health Alliance can call and talk to an AI
receptionist in real time, with interruptions, answers from approved information, callback and
appointment requests that become tasks in the Deskavo lead tracker, hand-off to a person, safe
handling of urgent medical calls, and a report against all 15 acceptance criteria (AC-01 to AC-15).

Built in three workstreams, as the directive asks:

| Workstream | What it holds |
|---|---|
| **Pulse Voice Engine** (`apps/voice`) | Telephony, live audio, speech-to-text, text-to-speech, interruptions, failure fallbacks. Reusable for any business. |
| **Pulse Healthcare** (config + safety rules) | The Avivo sample clinic: departments, hours, services, urgent-call rules, no clinical advice, appointment requests confirmed by staff. |
| **Deskavo** (API + dashboard, existing) | Businesses, minutes and limits, leads and callback tasks, alerts, usage and cost reporting, admin access. |

## What already exists (Section 9, simulated)

The API already runs a phone receptionist behind signed events (`/api/voice/events`):
menu for several businesses on one number, answers only from that business's approved FAQs,
callback capture (name, number, reason) into a lead for that business only, staff alert, minutes
per business with a reservation so parallel calls cannot pass the cap, 80% alert, voicemail at the
limit, provider outage goes to voicemail, duplicate events ignored, no audio recorded.
All of it is tested through `@pulse/voice`'s simulator. **This plan keeps all of that and puts a
real phone line and live voice in front of it.**

## How a live call works

```
Caller ──► Twilio number ──► POST /api/voice/twilio/incoming  (TwiML: connect a media stream)
                                   │
                    wss://…/voice/stream  (8 kHz audio both ways)
                                   ▼
                     Pulse Voice Engine (apps/voice)
                     ├─ audio in ──► Deepgram streaming speech-to-text (end-of-turn detection)
                     ├─ caller's turn (text) ──► signed call.input event ──► Deskavo API
                     │                               (business logic, AI answer, leads, minutes)
                     ├─ actions back: say / transfer / voicemail / hangup
                     ├─ say ──► Deepgram Aura-2 text-to-speech, streamed sentence by sentence ──► Twilio
                     └─ caller talks over the agent ──► stop playback at once ("clear"), listen
```

- **The API stays the brain.** The engine only turns audio into text and text into audio, and
  sends the same signed events the simulator sends today. Every existing rule and test keeps working.
- **Interruptions (AC-04):** Deepgram reports speech starting while the agent is talking; the
  engine tells Twilio to drop the queued audio and cancels the rest of the reply.
- **Speed:** replies are spoken sentence by sentence as they arrive; target under 1.5 seconds from
  the end of the caller's sentence to the first word back.
- **AI answers:** Gemini (existing key) writes the answer from the business's approved information
  only, checked before it is spoken (same rules as the WhatsApp and website agents: cite the source,
  numbers must match, no invented offers). Without AI, the approved text or a callback offer.

## Healthcare (Avivo sample clinic)

A separate sample business, clearly named **"Avivo Health Alliance (sample)"**, with synthetic
patients only and sample clinic information until Avivo approves real details.

| Scenario | What the agent does |
|---|---|
| Patient enquiry | Answers from the clinic's approved information (hours, location, services, what to bring) |
| Appointment or callback request | Takes name, callback number, department and preferred time; creates a callback task; says staff will confirm. Never books on its own. |
| Prenatal services | Answers service questions; routes to the Prenatal department or takes a callback |
| Menopause services | Same, Menopause department |
| Rescheduling | Takes the existing appointment detail and the new preferred time; task "Reschedule: confirm with patient" |
| Missed-call recovery | Calls that hang up before speaking, or go unanswered, become a "Missed call: call back" task |
| After hours | Says the clinic is closed and when it opens, takes a callback request |
| Departmental routing | "Prenatal", "menopause", "billing", "front desk" by voice or keypad |
| Human escalation | "Talk to a person" or an unanswered question: transfers to the staff test number in hours; after hours or no answer, a priority callback task |
| **Urgent medical call** | Words like chest pain, can't breathe, heavy bleeding, pregnant and bleeding, fainting, thoughts of self-harm: the agent stops, says "If this is an emergency, hang up and call 911 now", offers transfer to staff, flags the task as urgent, and never assesses symptoms |

Safety rules, in code and tested: no clinical advice, diagnosis or treatment suggestions (refused
with a fixed sentence and a hand-off); appointments are requests until staff confirm; no real
patient data; no audio recorded; no health details in logs (lead text only, behind sign-in).

## Callback tasks (CRM)

A callback task is a lead in the Deskavo tracker with its next step and due date ("Call back:
confirm prenatal appointment, today"), assigned to the business's staff with an alert. That is the
**clearly identified test integration** for AC-07. Repeated provider events cannot create a second
task (AC-15: event ids already deduplicated; the engine reuses one call id). HubSpot or a calendar
can be added later without changing the call flow.

## Failures (AC-10)

| Failure | What the caller hears / what happens |
|---|---|
| Speech-to-text down or drops | "Sorry, I'm having trouble hearing you. Please leave a message after the tone." → voicemail; call logged |
| Text-to-speech down | Twilio's built-in voice reads a fallback line, then voicemail |
| AI model down or slow | The approved answer, or "I'll have someone call you back" with callback capture |
| Deskavo API unreachable | Twilio fallback URL: a fixed message and voicemail |
| Engine crashes mid-call | Twilio fallback: voicemail; the call is closed and metered from Twilio's own record |

## Usage and cost (AC-11)

Per call: duration (from Twilio), AI seconds, and an estimated cost (Twilio + speech-to-text +
voice + AI, per-minute rates in one settings file) shown in the admin usage page and the CSV,
per business and per month.

## Delivery plan

| Day | Work | Criteria |
|---|---|---|
| **19 Dec** | Vendor accounts (after approval). Deploy API + engine to Render (HTTPS, WebSocket). Twilio number points to it. First live call: greeting spoken, caller's words logged. Engine tests with fake Deepgram and Twilio. | AC-01 |
| **20 Dec** | Full live loop: speech-to-text → API → AI answer → voice. Interruptions. Sentence streaming and latency. Failure fallbacks. | AC-02, 03, 04, 10 |
| **21 Dec** | Avivo sample clinic: departments, services, after-hours, urgent-call rules, no-advice guard, appointment / reschedule / callback tasks, transfer to a person, missed-call recovery. | AC-05 to 09, 14, 15 |
| **22 Dec** | Cost reporting. Management test access (phone number, admin sign-in, a one-page call script). Run all 15 criteria live, collect evidence, acceptance report. Docs: setup, deploy, architecture. | AC-11, 12, 13 + report |

Each day ends with an update to management: done, evidence, open items, spend so far.

## Tests

- Engine: fake Twilio stream and fake Deepgram (audio in, text out, barge-in, drops), no network.
- API: healthcare scenarios, urgent words, no-advice refusals, transfer, reschedule, missed calls,
  after hours, duplicate events, cost report.
- Live script on 22 Dec: every criterion called in on the real number, results recorded in
  `docs/acceptance-matrix.md`.

## Needed from management

1. **Approval of the C$100 demo spend** and the vendors: Twilio, Deepgram, Render. (Gemini existing.)
2. **Accounts created by the company** (payment details entered by management, not by engineering);
   API keys shared through a password manager or the host's secret settings, never by email.
3. **A company GitHub organisation**, to move the repository and give management admin access.
4. **A staff test phone number** to receive transfers, and Avivo sample details (or approval to
   use clearly marked sample data).

## Risks

| Risk | Plan |
|---|---|
| Approvals after 19 Dec | Each day late moves 22 Dec by a day; reported the same day |
| A Twilio trial account plays a trial message and only calls verified numbers | Upgrade with the approved credit before the demo |
| Canadian number paperwork (address requirement) | Use a US or toll-free number for the demo if a Canadian local number is delayed |
| Voice delay feels slow | Sentence streaming, shorter answers; option to try Deepgram's own voice-agent service if needed |
| Free hosting sleeps | Paid Starter plan (always on) is in the request |

## Not in this demo

Real patient data or production healthcare use (needs privacy, security and Avivo approvals),
real calendar booking, call recording, French voice (possible later), outbound calling.
