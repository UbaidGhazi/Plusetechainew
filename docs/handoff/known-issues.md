# Known issues

| # | Issue | Impact | Owner | Next step |
| --- | --- | --- | --- | --- |
| 1 | No staging or live hosting yet | Nothing tested on real infrastructure; voice and website intake staging (Dec 14–18) blocked | Babatunde (approve host) | Choose hosting; deploy staging; re-run all checks there |
| 2 | Supabase sign-in written but untested | Real sign-in, MFA and reset email unproven | Ubaid | Test against a Supabase project once created |
| 3 | No email provider: dev sender only | Staff alerts and callback summaries are marked sent but not delivered | Babatunde (choose provider) | Add a sender behind the existing interface |
| 4 | No voice provider: simulator only | No real calls; reconciliation against real provider logs unproven | Babatunde (stack approval) | Pick provider; write its adapter to the existing event shapes; staging tests |
| 5 | Rate limits are kept in memory | With more than one API instance, limits apply per instance | Ubaid | Move to a shared store (e.g. Redis or Postgres) before scaling out |
| 6 | Phone menu "couldn't tell which business" wording is a placeholder | Callers hear unapproved wording | Client / Babatunde | Approve wording; update `packages/shared/voice.js` |
| 7 | WhatsApp setup not done on the device | Section 10 checks not run | Ubaid with client | Follow [docs/whatsapp](../whatsapp/README.md) |
| 8 | Retention periods not decided | No live data allowed yet | Babatunde | Fill in [retention.md](retention.md) |
| 9 | Package minutes: the AI Receptionist plan says 200 minutes per month; the handoff gives 100 per business for the two-business pilot | Allowance may be read two ways | Babatunde | Confirm: 200 per number split 100/100, or 100 per business per plan |
| 10 | Voice AI answers come from FAQ matching inside a database transaction | A slow future AI provider would hold the transaction open | Ubaid | Move the answer call outside the transaction when a model-backed provider is added |
| 11 | No admin screen for a channel's monthly limit, chat site key or allowed domains | Set through the API or database during onboarding | Ubaid | Add fields to Admin → Channels |
| 12 | Industries of the two voice businesses not confirmed (spec 16) | Tenant wording stays generic | Babatunde | Confirm with the client |
| 13 | Firefox and WebKit tests not run yet | Browser coverage is Chromium only so far; the Playwright browser download stalled on the build machine | Ubaid | Run `npx playwright install firefox webkit` on another network or in CI, then `npm run e2e`; check real iOS and Android phones on staging |
| 14 | Landing speed measured locally only | The 2.5 s target is met locally with pre-rendering; unproven on real hosting | Ubaid | Lighthouse mobile on staging after the pre-rendered build is deployed |
| 15 | Demo recording has no narration | The video shows the flows without explanation | Ubaid | Record a voice-over or trim before sharing |

Update this list at every release; closed issues move to the release notes.
