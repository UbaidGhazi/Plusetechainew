import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import nodemailer from 'nodemailer'
import { COMPLAINT_NEXT_ACTION } from '@pulse/shared'

// Emails a new lead's details to one address, LEAD_ALERT_EMAIL (docs/agent.md, Part 7): demo and
// appointment requests from the website chat, "talk to a person", and the landing page form.
//
// - enqueue(tx, { leadId, businessId, kind }) runs inside the transaction that makes the lead, so an
//   email job exists exactly when the lead does. deliverPending() sends due jobs afterwards.
// - A failure is retried after 1, 5 and 30 minutes; after MAX_ATTEMPTS the job is "failed" and the
//   activity log says so (lead_email.failed). The lead itself is never affected.
// - The address and the lead's details go only into the email: logs and the database hold ids,
//   kinds and short error codes.
//
// Senders have one method, send({ to, subject, text, html }):
//   smtp     Gmail (or any SMTP server) with SMTP_USER and SMTP_PASS (a Gmail app password).
//   preview  local development without SMTP: each email is saved as an .eml file to open and check.

export const MAX_ATTEMPTS = 4
const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000]

const WHAT = {
  demo_request: 'Demo request',
  appointment: 'Appointment request',
  handoff: 'Talk to a person',
  inquiry: 'Demo request (website form)',
  phone_demo: 'Demo request (phone call)',
  phone_message: 'Message (phone call)',
  phone_callback: 'Call back (phone call)',
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
// Header lines must stay one line.
const oneLine = (s) => String(s).replace(/[\r\n]+/g, ' ').trim()

/** The email for one lead: { subject, text, html }. */
export function leadEmail(lead, kind, { dashboardUrl = 'http://localhost:5173' } = {}) {
  const what = lead.next_action === COMPLAINT_NEXT_ACTION ? 'Complaint' : WHAT[kind] ?? 'New lead'
  const link = `${dashboardUrl.replace(/\/+$/, '')}/admin/leads/${lead.id}`
  const rows = [
    ['Reference', lead.ref],
    ['Name', lead.contact_name],
    ['Email', lead.contact_email],
    ['Phone', lead.contact_phone],
    ['Next step', lead.next_action],
    ['Due', lead.due_date ? new Date(lead.due_date).toISOString().slice(0, 10) : null],
  ].filter(([, v]) => v)
  const subject = oneLine(`${what}: ${lead.contact_name} (${lead.ref})`)
  const text = [
    `${what} for ${lead.business_name}.`,
    '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    '',
    'Request:',
    lead.request,
    '',
    `Open the lead: ${link}`,
  ].join('\n')
  const html = `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#0f172a">
<h2 style="margin:0 0 12px">${escapeHtml(what)}</h2>
<table cellpadding="6" style="border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="color:#475569">${escapeHtml(k)}</td><td><strong>${escapeHtml(v)}</strong></td></tr>`).join('')}</table>
<p style="color:#475569;margin:16px 0 4px">Request</p>
<p style="white-space:pre-line;margin:0">${escapeHtml(lead.request)}</p>
<p style="margin:20px 0"><a href="${escapeHtml(link)}" style="background:#1e1b4b;color:#fff;padding:10px 16px;border-radius:999px;text-decoration:none">Open the lead</a></p>
</body></html>`
  return { subject, text, html }
}

/** Gmail or another SMTP server. For Gmail: SMTP_USER is the address, SMTP_PASS a 16-character app password. */
export function createSmtpSender({ host = 'smtp.gmail.com', port = 465, user, pass, from }) {
  const transport = nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } })
  return {
    name: 'smtp',
    async send({ to, subject, text, html }) {
      await transport.sendMail({ from: from || `"Deskavo leads" <${user}>`, to, subject, text, html })
    },
  }
}

/** Local development: each email saved as an .eml file in `dir`. Nothing is sent. */
export function createPreviewSender({ dir }) {
  const transport = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' })
  return {
    name: 'preview',
    dir,
    async send({ to, subject, text, html }) {
      const { message } = await transport.sendMail({ from: '"Deskavo leads" <leads@deskavo.test>', to, subject, text, html })
      await mkdir(dir, { recursive: true })
      await writeFile(path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomUUID().slice(0, 8)}.eml`), message)
    },
  }
}

/**
 * The lead mailer. to: the one address that receives the emails. Returns null when there is no
 * address (nothing is queued then).
 */
export function createLeadMailer({ db, sender, to, dashboardUrl, now = () => Date.now(), log = () => {} }) {
  if (!to || !sender) return null
  let running = null

  /** again: the customer came back on this lead, so the team is emailed about it once more. */
  async function enqueue(tx, { leadId, businessId, kind, again = false }) {
    const twice = again ? `do update set kind = excluded.kind, status = 'pending', attempts = 0, last_error = null, next_attempt_at = now()` : 'do nothing'
    await tx.query(`insert into lead_emails (lead_id, business_id, kind) values ($1, $2, $3) on conflict (lead_id) ${twice}`, [leadId, businessId, kind])
  }

  async function deliverOne(job) {
    const attempt = job.attempts + 1
    try {
      const { rows: [lead] } = await db.query(
        `select l.id, l.ref, l.contact_name, l.contact_email, l.contact_phone, l.request, l.next_action, l.due_date, b.name as business_name
           from leads l join businesses b on b.id = l.business_id where l.id = $1`,
        [job.lead_id],
      )
      await sender.send({ to, ...leadEmail(lead, job.kind, { dashboardUrl }) })
      await db.query(`update lead_emails set status = 'sent', attempts = $2, sent_at = $3, last_error = null where id = $1`, [job.id, attempt, new Date(now()).toISOString()])
      return true
    } catch (err) {
      const failed = attempt >= MAX_ATTEMPTS
      const code = String(err?.responseCode ?? err?.code ?? err?.name ?? 'send_failed').slice(0, 100)
      await db.query(`update lead_emails set status = $2, attempts = $3, last_error = $4, next_attempt_at = $5 where id = $1`, [
        job.id,
        failed ? 'failed' : 'pending',
        attempt,
        code,
        new Date(now() + (RETRY_DELAYS_MS[attempt - 1] ?? 0)).toISOString(),
      ])
      if (failed) {
        await db.query(
          `insert into activity_log (tenant_id, business_id, action, entity_type, entity_id, level, details)
           select tenant_id, id, 'lead_email.failed', 'lead', $2, 'error', $3 from businesses where id = $1`,
          [job.business_id, job.lead_id, JSON.stringify({ kind: job.kind, attempts: attempt, error: code })],
        )
      }
      log(`lead email not sent yet (attempt ${attempt}, ${code})${failed ? '; giving up' : ''}`)
      return false
    }
  }

  /** Sends every email that is due. Safe to call often; one run at a time. Returns how many were sent. */
  async function deliverPending() {
    if (running) return running
    running = (async () => {
      const { rows } = await db.query(
        `select id, lead_id, business_id, kind, attempts from lead_emails where status = 'pending' and next_attempt_at <= $1 order by created_at limit 20`,
        [new Date(now()).toISOString()],
      )
      let sent = 0
      for (const job of rows) if (await deliverOne(job)) sent++
      return sent
    })()
    try {
      return await running
    } finally {
      running = null
    }
  }

  const kick = () => {
    deliverPending().catch((err) => log(`lead email run failed (${err?.code ?? err?.name ?? 'error'})`))
  }

  return { enqueue, deliverPending, kick, sender: sender.name }
}

/** The sender from the environment: SMTP when SMTP_USER and SMTP_PASS are set, else the local preview (dev only). */
export function leadMailSenderFromEnv(env, { previewDir }) {
  if (env.SMTP_USER && env.SMTP_PASS) {
    return createSmtpSender({ host: env.SMTP_HOST || undefined, port: env.SMTP_PORT ? Number(env.SMTP_PORT) : undefined, user: env.SMTP_USER, pass: env.SMTP_PASS.replace(/\s+/g, ''), from: env.LEAD_ALERT_FROM || undefined })
  }
  if (env.NODE_ENV === 'production') return null
  return createPreviewSender({ dir: previewDir })
}
