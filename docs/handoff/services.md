# Service inventory and environment variables

No secret values here, ever. Values live in the host's secret settings.

## Services

| Service | Used for | Status | Owner | Notes |
| --- | --- | --- | --- | --- |
| Source repository | Code, issues | Active | Pulse (Babatunde) | Pulse-owned |
| Web hosting | `apps/web` static build | **Not chosen** | Pulse | Needs `/subscriptions` → pre-rendered page, other routes → `index.html` |
| API hosting | `apps/api` (Node 20.19+) | **Not chosen** | Pulse | One instance today (rate limits are in memory) |
| Postgres (Supabase planned) | Data | **Not set up** | Pulse | Migrations run on API start |
| Supabase Auth | Sign-in, MFA, reset email | **Not set up**; provider written, untested | Pulse | Dev sign-in until then |
| Email provider | Staff alerts, callback summaries | **Not chosen** | Pulse | Dev sender logs only |
| Voice provider | Phone receptionist | **Not chosen**; simulator only | Pulse, with Babatunde's approval | No paid service before stack approval |
| WhatsApp Business app | WhatsApp pilot | Client's phone | Client | No integration |

## Environment variables (names only)

### API (`apps/api`), server-side only

| Name | Required | Purpose |
| --- | --- | --- |
| `API_PORT`, `API_HOST` | No | Listen address (defaults 3001, 127.0.0.1) |
| `NODE_ENV` | Yes (`production`) | Secure cookies; refuses dev-only settings |
| `DATABASE_URL` | Yes in staging/live | Postgres connection |
| `DB_MEMORY` | Tests only | Throwaway in-memory database |
| `INQUIRY_BUSINESS_ID` | Yes with `DATABASE_URL` | Business that receives landing-page inquiries |
| `TRUST_PROXY` | Behind a proxy | So rate limits see the visitor's IP |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Yes in staging/live | Sign-in |
| `PASSWORD_RESET_REDIRECT_URL` | No | Where reset emails link to |
| `COOKIE_SECURE` | No | Override the Secure cookie flag |
| `APP_ORIGIN` | No | Extra origins allowed to send writes |
| `INQUIRY_RATE_LIMIT_MAX`, `AUTH_RATE_LIMIT_MAX`, `CHAT_RATE_LIMIT_MAX` | No | Raise limits (tests) |
| `VOICE_WEBHOOK_SECRET` | To enable voice | Signs voice provider events |
| `CHAT_PROVIDER` | Tests only | `broken` for fallback tests; refused in production |
| `ANTHROPIC_API_KEY` | No | Public demos: Claude picks the approved sample FAQ. Unset: scripted answers |
| `DEMO_MODEL` | No | Demo model (default `claude-haiku-5-5`) |
| `DEMO_DAILY_BUDGET_USD` | No | Daily model spend for the demos before scripted answers take over (default 1) |
| `DEMO_RATE_LIMIT_MAX` | No | Demo chat messages per IP per minute (default 20) |

### Web (`apps/web`), public: bundled into the browser, never secrets

| Name | Purpose |
| --- | --- |
| `VITE_APP_ENV` | `production` allows search indexing; `staging` shows `/demo/client-site` |
| `VITE_SUPPORT_EMAIL` | Support address in the dashboard footer |
| `VITE_MOCK_API` | Dev-only in-browser mock API |
| `VITE_DEMO_SITE_KEY` | Site key used by `/demo/client-site` (public) |

### Tools

| Name | Purpose |
| --- | --- |
| `VOICE_API_URL` | Where `npm run simulate -w apps/voice` sends events |
