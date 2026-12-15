# Plan: host the API so sign-in, dashboards and demos work online

Today the Vercel link (https://plusetechainew.vercel.app) serves the website only. Every `/api` call answers 404, so sign-in, the dashboards, the demo request and sign-up forms, the chat demos and the Deskavo assistant only work on localhost. This plan puts a **staging** API online behind the same link. It is not the public launch: the site stays hidden from search engines and holds sample data only.

## What the API needs (from the code)

- **One always-on Node server** (Node 20.19+). It sends pending alerts every 30 seconds, removes expired sessions every 15 minutes, and keeps rate limits in memory. Serverless functions would stop these jobs between requests and split the rate limits, so they would need rework first.
- **Postgres.** With `DATABASE_URL` set, migrations run on start; nothing is seeded.
- **Supabase sign-in.** The local "password demo" sign-in refuses to run with a real database or in production, on purpose. The Supabase provider is written but has never been tried against a real project (blocker B-7).
- **Same site as the website**, so the session cookie (`Secure`, `SameSite=Lax`) and CSRF check work. Vercel can forward `/api/*` and `/widget*` to the API host, so the browser only ever sees the Vercel address.
- Optional, server-side only: `GEMINI_API_KEY` (Deskavo assistant) and `ANTHROPIC_API_KEY` (demos). Without them, both use their scripted approved answers. No email provider is chosen, so alerts are logged, not sent.

## Recommended setup

| Part | Recommendation | Why |
|---|---|---|
| Website | Keep Vercel (already live) | Nothing changes for visitors |
| Database and sign-in | **Supabase, one project, Canada region** (planned in `docs/handoff/services.md`) | One service for Postgres, sign-in, 6-digit codes and reset emails; data stays in Canada |
| API | **An always-on container host with a Canadian region**, e.g. Fly.io (Toronto). Render or Railway also work if their region list suits you | Runs the server as it is, with no rework; one instance matches the in-memory limits |
| Connection | Vercel forwards `/api/*`, `/widget.js` and `/widget/*` to the API | Same site: cookies and CSRF work unchanged |

Alternative: run the API as Vercel Functions. Possible, but it needs the background jobs moved to scheduled jobs and the rate limits moved to a shared store. More work, and more to test.

## Steps (each needs your approval first)

**Step A — Decisions and accounts (you).**
- Approve the stack and any paid tier. Per the service list, no paid service is used before Babatunde approves it.
- Create the Supabase project (Canada) and the API host account. I cannot create accounts or type keys or passwords.
- You paste the secrets into each host's secret settings yourself; they never go in the code, chat or `VITE_` variables.

### Step A checklist

1. **Approval.** Babatunde approves the stack (Supabase, Fly.io, Vercel) and any paid tier before anything is paid for.
2. **Supabase** (supabase.com): new project, region **Canada (Central)**, name e.g. `deskavo-staging`. Keep the database password in your password manager.
   - Authentication → Sign In / Providers: Email on; turn **off** "Allow new users to sign up" (staff accounts are created by you or an admin, never by visitors).
   - Authentication → Multi-Factor: TOTP (authenticator app) **on**.
   - Authentication → URL Configuration: Site URL `https://plusetechainew.vercel.app`; add the same address to Redirect URLs.
3. **Fly.io** (fly.io): create an account and install its command-line tool (fly.io/docs/flyctl/install). Then sign in with `fly auth login`; you type the password, not me.
4. **Vercel:** two projects deploy this repo, `plusetechainew` and `plusetechainew-krdj`. Choose one to keep as staging; the other can be removed later.
5. **Send me in chat (not secret):** the Supabase project URL (`https://<ref>.supabase.co`), the Fly app name you want (e.g. `deskavo-api-staging`), and which Vercel project to keep.
6. **Never send in chat:** the database connection string, the Supabase keys or any password. In step C you add those yourself with `fly secrets set`; I will give you the exact command with blanks to fill.

**Step B — Code changes (me, on a branch, with tests).**
- API container setup: build the chat widget, start the server listening on all interfaces, health check on `/api/health`, `NODE_ENV=production`, `TRUST_PROXY` on.
- `vercel.json`: forward `/api/*` and `/widget*` to the API address; keep `noindex`.
- A staging data command: loads the synthetic sample businesses into the staging database and sets `INQUIRY_BUSINESS_ID`. No real customer data.
- Supabase test users for the seeded roles (admin, lead staff, owner, staff), with 6-digit codes for admin and lead staff, linked to the seeded accounts.

**Step C — Deploy staging and test.**
- Deploy the API; you add the secrets.
- On the Vercel link: sign in as each role (with codes where required); check the dashboards, demo request and sign-up forms, the chat demos and the assistant.
- Rerun the acceptance matrix's isolation and permission rows against staging, and update `docs/acceptance-matrix.md` (clears B-7 if they pass).

**Step D — Later, not in this plan.** Point `deskavo.ca` at production, choose an email provider, decide retention periods, and launch. All need management approval (blockers B-3 and B-5).

## Risks

- Supabase sign-in has never run, so Step C may find bugs there; they get fixed and tested before the link is shared.
- Staging is reachable by anyone with the link. It holds sample data only and uses real sign-in; the "password demo" sign-in is never online.
- Model keys cost money per use: the demo has a daily budget (`DEMO_DAILY_BUDGET_USD`, default 1 USD) and the assistant a daily reply cap.
