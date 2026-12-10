# Pulse BusinessOS

Build plan: `PLAN (2).md`. Spec: `Pulse_BusinessOS_Frontend_Spec_v4.pdf` (v4). The handoff wins when they conflict.
Build one plan section at a time.

## Stack
- npm workspaces: apps/web, apps/widget, apps/api, apps/voice, packages/shared, packages/db
- Web: React + Vite, JavaScript only (.js/.jsx, no TypeScript, no Next.js), React Router, TanStack Query, Tailwind v4
- API: Fastify (JavaScript). Every permission check and secret lives in the API, never the frontend.

## Rules
- Route guards in the web app are UX only; the API checks session, role and business on every request.
- No secrets in VITE_ variables. No tokens in localStorage; HTTP-only cookies + CSRF protection.
- Neutral platform wording (lead, request, business, appointment); industry wording only in tenant content.
- Never commit .env or the handoff PDF.

## Commands
- `npm run dev` (API on 3001, web on 5173 with /api proxy). The API does not restart on file changes: restart it by hand. `npm run dev:watch -w apps/api` watches, but its restarts can damage the local `.data/pglite` database (the repo is in OneDrive); fix with `npm run db:reset`.
- `npm run lint`, `npm test`, `npm run build`, `npm run e2e`
- `npm run check:built` after a build: no API key, secret or C$50 offer text in the built files
