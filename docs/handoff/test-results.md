# Test results

How to run: `npm run lint`, `npm test`, `npm run build`, `npm run e2e` (see the README). Record each
run below; staging runs are added once hosting is approved.

## Latest runs

| Date | Where | Commit | Lint | Unit tests | Build | e2e | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-06 | Local (Windows, Chromium) | Section 11 commit | 0 problems | 342 passed (api 147, web 119, shared 38, db 21, widget 12, voice 3, scripts 2) | Passed (web main 406 kB, widget.js 4 kB) | 81 passed, 3 skipped | Firefox and WebKit not run: the browser download failed on this machine (known issue 13). Landing LCP 2.2 s under full test load |
| | Staging | | | | | | Pending hosting approval |

## Spec 15 acceptance tests

| # | Test | Pass condition | Automated by | Local | Staging |
| --- | --- | --- | --- | --- | --- |
| 1 | Submit the demo form end to end | One lead, correct assignment, alert, due date, manual follow-up | `e2e/leads.spec.js` "acceptance 1"; `api/test/leads.test.js`, `inquiries.test.js` | Pass | |
| 2 | Submit the same form twice | No second lead | `e2e/landing.spec.js` "same reference for a duplicate"; `api/test/inquiries.test.js` | Pass | |
| 3 | Let a due date pass | Lead appears in Overdue | `e2e/leads.spec.js` "acceptance 3"; `api/test/leads.test.js` | Pass | |
| 4 | Send an 11th chat message after 10 replies | Contact form; no AI reply | `e2e/widget.spec.js` "acceptance 4"; `api/test/widget.test.js` | Pass | |
| 5 | Reach chat monthly cap; break the AI service | Fallback form | `e2e/acceptance.spec.js` (both); `api/test/widget.test.js`; widget unit tests | Pass | |
| 6 | Ask an unknown, price or availability question | Handoff; nothing invented | `e2e/widget.spec.js` "acceptance 6"; `api/test/widget.test.js` | Pass | |
| 7 | Open another business's lead URL | Not found; nothing leaked | `e2e/leads.spec.js` "acceptance 7"; `api/test/leads.test.js` | Pass | |
| 8 | Turn off one channel as admin | Others keep working; history kept | `e2e/admin.spec.js` "acceptance 8"; `api/test/admin.test.js` | Pass | |
| 9 | Export lead data and usage | Only permitted records, correct totals | `e2e/leads.spec.js` "Export CSV", `e2e/admin.spec.js` usage export; `api/test/admin.test.js`, `leads.test.js` | Pass | |
| 10 | Keyboard and 360 px mobile pass | Every action reachable and readable | `e2e/sweep.spec.js` (every page, desktop and 360 px: axe, no sideways scroll, Tab reach and focus ring); `e2e/styleguide.spec.js`; drawer and dialog tests | Pass | |

## Spec 14 quality targets

| Target | Check | Local | Staging |
| --- | --- | --- | --- |
| Landing page largest content under 2.5 s on mobile | `e2e/sweep.spec.js` (slow 4G, 2x CPU, 360 px, pre-rendered page): 1.5 s alone, 2.2 s under full test load. Without pre-rendering it measured 3.5 s | Pass | Run Lighthouse (mobile) on a mid-range phone |
| Widget script small and async | widget.js 4 kB (1.8 kB gzip), `async` loader | Pass | |
| Browsers: Chrome, Safari, Edge, Firefox, iOS, Android | Chromium desktop and 360 px touch run; Firefox and WebKit projects run when installed | Chromium only | Manual check on real iOS and Android phones |
| No personal data in URLs or logs | Log serializer (method and path only); search uses refs | Pass (code review, tests) | |

## Handoff page 5: phone receptionist (simulation)

| Test | Automated by | Simulation | Staging |
| --- | --- | --- | --- |
| A and B get only their own FAQs, callback messages and usage | `api/test/voice.test.js` "separation" | Pass | |
| Ambiguous selection collects and sends nothing | "ambiguous selection" | Pass | |
| One alert per business at 80%; at the cap only that business falls back | "80/100 boundaries" | Pass | |
| Repeated events count once; simultaneous calls cannot bypass the cap | "duplicate events and concurrent calls", "lost end-of-call events" | Pass | |
| Provider outage: fallback answers, incident flagged | "provider outage" | Pass | |
| Cycle reset: counters reset, past totals auditable | "cycle reset" | Pass | |
| Disabling the channel keeps lead history | "approval and rollback" | Pass | |

## Handoff page 3: WhatsApp

Run by hand from a test phone; results go in [docs/whatsapp/acceptance.md](../whatsapp/acceptance.md).
Status: not run yet (setup on the client's phone pending).
