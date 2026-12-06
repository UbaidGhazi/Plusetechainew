# Support and incident runbook

First look: **Admin → Activity** (incidents, warnings, failed deliveries) and the API logs (method
and path only; no personal data is logged). Severity: **P1** privacy or all leads lost; **P2** a
channel down for a client; **P3** degraded (alerts delayed, usage mismatch).

## Incidents

### Suspected data leak or wrong business sees data (P1)

1. Suspend the affected tenant(s) (Admin → tenant → Account → Suspend) to stop sign-in.
2. Tell Babatunde immediately. Do not delete anything: activity log and leads are evidence.
3. Check the API logs and activity log for the user and time window; record what was exposed.
4. Fix, add a test that reproduces it, deploy, then reactivate. Follow Pulse's breach-notice duties.

### Voice provider outage or AI failure on calls (P2)

- Automatic: callers go to the business's approved voicemail fallback; each call logs
  `voice.fallback` as an **Incident** with the reason.
- If incidents repeat: turn the voice channel to **Fallback** (Admin → Channels) so callers go
  straight to voicemail while the provider is down. Turn it back **On** afterwards and place a test
  call.
- Simulated provider only today: no live number exists yet.

### Chat widget not answering (P2)

- Automatic: visitors get the contact form ("Chat isn't available right now"), which still makes a
  lead; `chat.fallback` is logged.
- Check the widget files are built (`npm run build -w @pulse/widget`) and the client site's domain
  is in the channel's allowed domains.

### Usage cap reached (expected)

- Logged once per business per cycle (`usage.cap_reached`). AI stops for that business only; the
  fallback answers. Raise the channel's monthly limit only with a signed change from the client and
  Pulse; never set up automatic overage.

### Phone usage mismatch (P3)

- `voice.usage_mismatch` means Pulse and the provider measured a call differently by more than
  5 seconds. Compare the provider's call log for that call id; correct billing by hand if needed.

### Staff alert emails failing (P3)

- `notification.failed` entries; alerts retry after 1 and 5 minutes, then stop. Leads are never
  lost: staff still see them in the tracker. Check the email provider (dev sender today).

### API down (P1)

- Health check: `GET /api/health`. Restart the service; check `DATABASE_URL` reachability.
  Inquiries already submitted are in the database; the landing page shows an error state and asks
  visitors to try again.

## Fallback and rollback steps

| What | How | Undo |
| --- | --- | --- |
| One channel for one business | Admin → tenant → Channels → Off or Fallback (confirm) | Set back to On |
| Whole client account | Admin → tenant → Account → Suspend (channels to Fallback) | Activate, then turn channels On |
| Bad deploy | Redeploy the previous release tag (recorded in [launch-gate.md](launch-gate.md)) | Redeploy the new tag |
| Migration | Migrations only add (tables, columns, allowed values) and run on API start. Before deploying one, take a database backup; to roll back, restore the backup and deploy the previous tag | — |

Rolling back never deletes leads, notes or the activity log.

## Data export

- Per customer: lead CSV and usage CSV from the app (see [admin-guide.md](admin-guide.md#exports)).
- Whole database (Postgres/Supabase): `pg_dump --format=custom --no-owner "$DATABASE_URL" > pulse-YYYYMMDD.dump`
  from a trusted machine; store encrypted; restore with `pg_restore`. Never email exports.

## Service owners

See [services.md](services.md).
