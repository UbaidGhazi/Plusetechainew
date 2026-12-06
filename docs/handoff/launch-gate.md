# Launch gate (handoff page 13)

Complete every line before a live client account is activated. A staging demo is not approval.

Client: ______________________ Tenant id: ______________________

## Documented and approved

| Item | Value / where recorded | Approved by | Date |
| --- | --- | --- | --- |
| Approved FAQs (version per business) | Admin → Profile → FAQ version | | |
| Callback inbox per business | Admin → Routing | | |
| Fallback destination per business (voicemail box / contact) | Admin → Routing | | |
| Billing start date and billing day | Tenant activation date, billing day | | |
| Plan, setup fee, monthly rate, allowances | Tenant | | |
| Retention and deletion periods | [retention.md](retention.md) | | |
| Audio recording | Off (default) | | |

## Passed in staging

| Check | Evidence ([test-results.md](test-results.md) run id / date) | Result |
| --- | --- | --- |
| Voice route: Business A (menu 1) | | |
| Voice route: Business B (menu 2) | | |
| Cap isolation: one business at cap, the other live | | |
| WhatsApp workflow ([acceptance](../whatsapp/acceptance.md)) | | |
| Website form to lead (acceptance test 1) | | |
| All 10 spec acceptance tests | | |
| No unresolved blocker affecting privacy or core flows ([known-issues.md](known-issues.md)) | | |

## Release record

| | |
| --- | --- |
| Release version (git tag) | |
| Commit | |
| Final checks run (lint, test, build, e2e) and date | |
| Rollback owner | |
| Previous release to roll back to | |
| Babatunde approves release | name / date |
| Client confirms handoff | name / date |
