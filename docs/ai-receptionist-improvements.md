# AI receptionist: improvements plan

Follows `docs/ai-receptionist-plan.md` (built: bridge, prompt, action graph, after-call summary,
Twilio routes, admin browser test phone). This file lists what comes next, in build order.

## Before the 22 Dec demo

| # | Change | How | Done when |
|---|---|---|---|
| 1 | Calls end at 10 minutes | The bridge tells the agent at 9 minutes to wrap up, and hangs up at 10. `VOICE_MAX_CALL_MINUTES` changes it. | A stand-in call is warned at 9 min and hung up at 10 (test). |
| 2 | Email alert for phone leads | Demo requests, messages and "call back" leads from calls go to `LEAD_ALERT_EMAIL`, like website leads (same retry queue). | A phone lead queues one email with "Phone call" in the subject (test). |
| 3 | Helena voice | Default voice `aura-2-helena-en`; `VOICE_AGENT_VOICE` still overrides. | Settings use Helena. |
| 4 | Staff hear why before a transfer | Twilio plays a short line to the staff member when they answer ("Deskavo AI call: wants pricing"), then connects. The reason comes from the agent's transfer request, in a signed token. | The transfer TwiML has the briefing URL; the briefing route needs a Twilio signature (tests). |
| 5 | Faster answers | Measured on 20 Dec with the real agent (3 questions each): first audio after 1.0 to 1.4 s with the full knowledge (20.7k-character prompt), 0.9 to 1.2 s with it cut to 11.9k. The difference is within noise, so the knowledge stays whole. | Done: no change needed. |

Built on 20 Dec: 1 to 4 above, plus 6 (calls list), 7 (cost estimate), 8 (call limit and block list) and 9 (press 0).
New optional settings in `.env`: `VOICE_MAX_CALL_MINUTES` (default 10), `VOICE_BLOCKED_NUMBERS` (comma-separated).

## Soon after the demo

| # | Change | How |
|---|---|---|
| 6 | Calls page | New table `receptionist_calls` (one row per call: start, end, length, outcome, summary, test or real, lead). Section on `/admin/voice` lists the latest calls. No audio, no transcript stored. |
| 7 | Cost per call | From the call length: Deepgram Voice Agent (BYO LLM) rate per minute, shown per call and for the month. Twilio minutes shown separately. |
| 8 | Spam limit and block list | More than 5 calls from one number in an hour are answered with a short message and ended. `VOICE_BLOCKED_NUMBERS` (comma-separated) are ended at once. |
| 9 | Press 0 for a person | A keypad 0 during the call starts the transfer (same rules: open hours, real calls). |
| 10 | French | Check Deepgram's French listening and voices on a phone line first; then a French prompt when the caller speaks French. Needs a decision after hearing samples. |
| 11 | Test set | 20 to 30 written test calls (pricing, wrong date, angry caller, "a person please") run against the real agent with text input. Opt-in script, as it uses paid minutes. |

## To sell it as a product (needs CEO approval)

| # | Change | Note |
|---|---|---|
| 12 | Each business its own receptionist | Own number, knowledge, voice and hours. The biggest change: numbers per business, admin setup, usage limits per plan. |
| 13 | Real calendar booking | Book a free slot during the call instead of a request. Reuse the website agent's calendar check. |
| 14 | SMS confirmation | Blocked until Twilio SMS registration (10DLC or Canadian equivalent) is approved. |

## Rules that stay

No audio stored. Phone numbers never in logs. The AI only asks for actions; the action graph decides.
Keys only in `.env`.
