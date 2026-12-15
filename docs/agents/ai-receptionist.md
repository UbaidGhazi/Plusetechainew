# AI Receptionist — plan to real customers

**Status:** Available now · **Plan:** C$79/month + C$149 setup · **Allowance:** 1 telephone number, 200 call minutes, 15 approved FAQs · **Code:** `ai_receptionist`

**What the site promises:** answers routine questions, captures callback details and delivers organized call summaries to the team, so fewer calls are missed.

## Today
- Complete call logic behind a provider-neutral contract (`POST /api/voice/events`, signed events): a keypad or spoken menu when one number serves several businesses, answers from the chosen business's FAQs and hours, callback capture (name, number, reason), summary to that business's inbox only, minutes counted per business, 80% alert, voicemail at the cap or on failure, usage reconciled with the provider's report.
- Tested only with the simulator (`apps/voice` and `apps/api/test/voice.test.js`); acceptance row 7 passes simulated.
- Missing: a real phone service, the adapter to it, real calls.

## Steps
1. **Foundations** (shared): API hosted; email provider (summaries and alerts are emailed).
2. **Choose the phone service** (paid; Babatunde approves). Must offer: Canadian numbers; incoming-call webhooks; keypad and speech input; text-to-speech; transfer to voicemail; signed webhooks; usage reports; recording that can stay **off**.
3. **Build the adapter** in `apps/voice`: the service's webhooks → Deskavo's signed `call.started`, `call.input`, `call.ended`, `session.failed`, `usage.reported`; Deskavo's `say`, `gather`, `voicemail`, `hangup` → the service's call instructions; enforce `aiSecondsLeft`. Tested with recorded sample webhooks, then the existing simulator tests through the adapter.
4. **Staging number** with two sample businesses on the menu. Real calls: AI disclosure at the start, menu choice, FAQ answer, callback captured, summary email to the right inbox only, voicemail on service failure, cap reached, minutes match the service's report, a repeated event counts once.
5. **Accessibility and privacy check:** clear speech, a way to reach a person, no audio stored, caller details only in the lead.
6. **Pilot** on the business's own number: FAQs (up to 15) approved, callback inbox and voicemail destination set, launch gate signed. Watch minutes, failed calls and callback times for two weeks.

## Decisions
- Phone service.
- Whether a separate after-hours greeting is wanted (not a feature today).

## Rules that must hold
- Says it is an AI at the start of every call; answers only from approved FAQs; no advice.
- No audio recording by default; no caller details kept on the call record once the lead is saved.

## Done means
Acceptance row 7 passes with real calls on staging, the launch gate is signed for the pilot, and two weeks of pilot use show no open privacy or core-flow defect.
