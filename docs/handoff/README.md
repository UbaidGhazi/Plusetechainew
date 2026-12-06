# Handoff package (plan Section 11, handoff page 13)

What Pulse needs to run BusinessOS without the original engineer. Babatunde signs off after
reviewing these; a staging demo is not approval to activate a live client account.

| Document | Purpose |
| --- | --- |
| [admin-guide.md](admin-guide.md) | Day-to-day admin tasks: tenants, profile, FAQs, routing, channels, usage, accounts, exports |
| [runbook.md](runbook.md) | Support and incidents, fallback and rollback steps, data export |
| [services.md](services.md) | Service inventory with owners, and every environment variable name (no values) |
| [launch-gate.md](launch-gate.md) | The checklist that must be complete before a live client account is activated |
| [retention.md](retention.md) | What data is kept and for how long (periods to be decided by Pulse) |
| [onboarding-checklist.md](onboarding-checklist.md) | Bringing a new client live |
| [known-issues.md](known-issues.md) | Open issues with owners and next steps |
| [test-results.md](test-results.md) | Acceptance tests mapped to automated tests, with the latest results |

Also part of the package:

- Source repository and deployment instructions: [README](../../README.md) (Getting started, Deploying).
- Data model and endpoints: [data-model.md](../data-model.md), [api.md](../api.md).
- WhatsApp setup pack: [docs/whatsapp](../whatsapp/README.md).
- Demo recording: `npm run demo:record -w @pulse/web` records the scripted walkthrough to
  `apps/web/demo-output/` (synthetic data); narrate or trim it before sharing.

No document here contains secret values. Never add them.

## Out of scope (handoff page 13)

Full brokerage CRM, MLS feeds, auto-booking, outbound campaigns, WhatsApp API and custom
integrations.
