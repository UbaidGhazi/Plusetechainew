# Pulse BusinessOS

Build plan: `PLAN (2).md`. Spec: `Pulse_BusinessOS_Frontend_Spec_v4.pdf` (v4). The handoff wins when they conflict.
Build one plan section at a time.

## Stack
- npm workspaces: apps/web, apps/widget, apps/whatsapp, packages/shared, packages/db. Python server: apps/server
- Web: React + Vite, JavaScript only (.js/.jsx, no TypeScript, no Next.js), React Router, TanStack Query, Tailwind v4
- API and agents: Python, FastAPI (`apps/server`). `apps/api` and `apps/voice` are the old JavaScript server, kept only to go back to; add nothing there. After a change in packages/shared: `npm run shared:export`. Every permission check and secret lives in the API, never the frontend.

## Rules
- Route guards in the web app are UX only; the API checks session, role and business on every request.
- No secrets in VITE_ variables. No tokens in localStorage; HTTP-only cookies + CSRF protection.
- Neutral platform wording (lead, request, business, appointment); industry wording only in tenant content.
- Never commit .env or the handoff PDF.

## Commands
- `npm run dev` (API on 3001, web on 5173 with /api proxy). The API does not restart on file changes: restart it by hand. Without a `DATABASE_URL` it uses sample data (password "demo"). First-time Python setup: `apps/server/README.md`.
- `npm run lint`, `npm test`, `npm run server:test`, `npm run build`, `npm run e2e`
- `npm run check:built` after a build: no API key, secret or C$50 offer text in the built files
