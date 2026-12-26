# Pulse BusinessOS

The product workspace for Pulse Tech AI's subscriptions: a landing page with an inquiry form, a lead tracker, an admin view and, if confirmed, a chat widget and phone receptionist.

## Layout

| Path | What it is |
| --- | --- |
| `apps/web` | React + Vite single-page app (JavaScript/JSX, React Router, TanStack Query, Tailwind v4) |
| `apps/server` | The API and the website, WhatsApp and phone agents (Python, FastAPI). All permission checks and secrets live here |
| `apps/api` | The old JavaScript API, kept only to go back to |
| `apps/widget` | Chat widget loader and iframe page (Section 8) |
| `apps/voice` | The old phone audio bridge, and the simulated keypad line (Section 9) |
| `packages/shared` | Zod schemas and constants shared by web and API |
| `packages/db` | Schema, migrations, seed (Section 3) |

## Getting started

Requires Node 20.19 or newer, and Python 3.12 or newer set up as in [apps/server/README.md](apps/server/README.md).

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

- Web: http://localhost:5173 (calls to `/api` are proxied to the API, so cookies stay same-site)
- API health: http://localhost:3001/api/health

The dev-only component gallery is at http://localhost:5173/styleguide. Components live in `apps/web/src/components/ui`.

Sign in at http://localhost:5173/login with any seeded user (for example `a@harbour.test` for staff, `admin@pulse.test` for admin) and the password `demo`. `admin@pulse.test` and `both@harbour.test` also ask for a 6-digit code: add the demo secret `JBSWY3DPEHPK3PXP` to any authenticator app. This works only with the sample data (no `DATABASE_URL` in `.env`).

## Data

Without a `DATABASE_URL`, `npm run dev` makes a throwaway Postgres, applies `packages/db/migrations` and loads synthetic sample data, fresh at every start. Set `DATABASE_URL` to use a real Postgres instead. The data model and endpoint list are in [docs/data-model.md](docs/data-model.md) and [docs/api.md](docs/api.md).

To build screens before the API exists, set `VITE_MOCK_API=true` in `.env`. The browser then answers `/api` calls from an in-memory mock (`apps/web/src/mocks`) using the same seed data. Sign in as any seeded `*.test` user with the password `demo`, e.g. `a@harbour.test`.

## Phone receptionist (simulated)

Only a simulated voice provider exists for now (`apps/voice`). There is no real phone number or paid service until the stack is approved. The API takes signed provider events at `POST /api/voice/events`; the call flow, minute caps and fallbacks are in `apps/server/app/keypad_line.py`. To hear a call against the dev API, set the same `VOICE_WEBHOOK_SECRET` for both, then run:

```powershell
npm run simulate -w apps/voice -- 1 "What are your hours?"
```

The simulated call creates a real phone lead and uses minutes in the local database. Audio is never recorded.

## WhatsApp setup

WhatsApp runs in the client's own WhatsApp Business app; Pulse doesn't connect to it. The setup pack (profile, messages, saved replies, labels, acceptance checks and walkthrough) is in [docs/whatsapp](docs/whatsapp/README.md). Agents log WhatsApp chats as leads with **New lead → Came in by: WhatsApp**. The click-to-chat link and QR code are made locally:

```powershell
npm run whatsapp:link -- --number "+1 555 010 0200" --voice "+1 555 010 0100"
```

## Checks

```powershell
npm run lint
npm test
npm run server:test
npm run build
npm run e2e
```

`npm run e2e` runs Playwright at desktop and 360 px widths against the production build (port 4173, pre-rendered like a launch build) with the real API on a throwaway database (port 3101): smoke, landing-page, sign-in, lead-tracker and admin tests, plus a sweep of every page for axe (WCAG 2.1 AA), sideways scrolling and keyboard reach (acceptance test 10) and the landing-page speed check. Chat widget tests run against a staging build's `/demo/client-site` (port 4174); acceptance test 5 (chat cap and a broken AI service) runs against a second API with a broken chat provider (ports 3102 and 4175). Smoke, landing, sign-in and widget tests also run in Firefox and WebKit (iPhone). Design-system tests run against `/styleguide` on the dev server (port 5174). On first use, run `npx playwright install chromium firefox webkit` in `apps/web`. Test results and the acceptance matrix: [docs/handoff/test-results.md](docs/handoff/test-results.md).

## Deploying

The host must return `index.html` for app routes, so a page refresh does not give a 404. Every build except `VITE_APP_ENV=production` ships a `noindex` meta tag and a `robots.txt` with `Disallow: /`. On staging, also have the host send `X-Robots-Tag: noindex`. Set `VITE_APP_ENV=staging` on staging to enable `/demo/client-site`.

The public launch build:

```powershell
$env:VITE_APP_ENV = "production"; npm run build -w @pulse/web
```

Every build also pre-renders the public pages (`apps/web/scripts/publicPaths.js`), so they show before any JavaScript runs: the landing page becomes `dist/index.html`, the others `dist/<page>/index.html`, and the plain app shell moves to `dist/app.html`. Serve those pages from their files, every other route from `app.html`, and redirect the old address `/subscriptions` to `/`.

The handoff package (admin guide, runbook, service list, launch gate, retention, known issues, test results) is in [docs/handoff](docs/handoff/README.md). A demo video of the main flows: `npm run demo:record -w @pulse/web` (saved to `apps/web/demo-output/`).

The API needs `INQUIRY_BUSINESS_ID` (the business that receives landing-page inquiries) whenever `DATABASE_URL` is set. Behind a load balancer or proxy, set `TRUST_PROXY` so the inquiry rate limit sees the visitor's IP. The rate limiter keeps its counts in memory, so it holds for one API instance only.

The chat widget: run `npm run build -w @pulse/widget` before starting the API, which serves the loader at `/widget.js` and the chat panel at `/widget/frame` (allowed only on each channel's `allowed_domains`). Client sites embed `<script src="https://<api host>/widget.js" data-site-key="pk_..." async></script>`. `CHAT_RATE_LIMIT_MAX` sets messages per IP per minute (default 30). Answers come from approved FAQs only; no AI key is used.

Sign-in needs `SUPABASE_URL` and `SUPABASE_ANON_KEY` on the API (server-side only). Serve the web app and API on the same site over HTTPS so the session cookie (`Secure`, `SameSite=Lax`) is sent.
