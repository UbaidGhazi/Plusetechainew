import { COMPLAINT_NEXT_ACTION, PLANS, nextBusinessDay, todayIn } from '@pulse/shared'
import { addNote, digits, joinLead, lockCustomer, sameCustomer } from '../customerLeads.js'
import { enqueueNotifications, staffOf } from '../notifications.js'

// Delivers the website agent's outbox (docs/agent.md, step 5): each demo request, appointment request
// or "talk to a person" becomes one lead in the business's dashboard, with a short summary of the chat, and the
// business's staff get an alert, all in one transaction.
//
// - One customer, one open lead: a visitor who already has an open lead (from a call, WhatsApp, a form or
//   an earlier chat) gets no second one. The request goes on that lead (customerLeads.js), and the team is told.
// - Exactly one lead per request: the outbox row's id is the lead's idempotency key, so a retry after
//   a crash finds the lead instead of making a second one.
// - A failure is retried with a growing delay; after MAX_ATTEMPTS the row waits in "review" and the
//   activity log says so (agent.request_failed), for the admin. Nothing is lost.
// - No contact details in logs: only ids, kinds and error codes.

export const MAX_ATTEMPTS = 5
const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 3600_000]

const WHAT = {
  demo_request: 'Requested a demo in the website chat.',
  appointment: 'Asked for an appointment in the website chat.',
  handoff: 'Asked to talk to a person in the website chat.',
}
const NEXT_ACTION = { demo_request: 'Book the demo', appointment: 'Confirm the appointment time', handoff: 'Reply to chat request' }

const planName = (code) => PLANS.find((p) => p.code === code)?.name ?? code

/** The lead's request text: what the visitor wants and what the chat covered. At most 1,000 characters. */
export function leadSummary(payload, questions = []) {
  const lines = [WHAT[payload.kind] ?? WHAT.demo_request]
  if (payload.preferredTime) lines.push(`Preferred time: ${payload.preferredTime} (not confirmed yet)`)
  if (payload.businessName) lines.push(`Business: ${payload.businessName}`)
  const r = payload.recommendation
  if (r?.planCodes?.length) {
    const use = [r.channels?.length && `uses ${r.channels.join(', ')}`, r.calls != null && `about ${r.calls} call minutes a month`, r.chats != null && `about ${r.chats} chats a month`].filter(Boolean).join('; ')
    lines.push(`Recommended: ${r.planCodes.map(planName).join(' + ')}${use ? ` (${use})` : ''}`)
  }
  if (payload.told) lines.push(`Told us: "${payload.told}"`)
  if (payload.topics?.length) lines.push(`Asked about: ${payload.topics.join(', ')}`)
  if (questions.length) lines.push(`Questions: ${questions.map((q) => `"${q}"`).join(' ')}`)
  if (payload.locale === 'fr') lines.push('Language: French')
  let text = lines.join('\n')
  if (text.length > 1000) text = `${text.slice(0, 997)}...`
  return text
}

export function createAgentOutbox({ db, notifier = null, leadMailer = null, now = () => Date.now(), log = () => {} }) {
  let running = null

  /** The visitor's own questions in the chat (not the contact-detail answers), last 5. */
  async function questionsOf(chatId) {
    const { rows } = await db.query(
      `select visitor_text from agent_messages
        where chat_id = $1 and reply->>'by' in ('rule', 'approved', 'ai', 'advisor') and visitor_text like '%?%'
          and reply->>'kind' not in ('greeting', 'small_talk', 'thanks', 'bye', 'who')
        order by position desc limit 5`,
      [chatId],
    )
    return rows.map((r) => r.visitor_text.slice(0, 150)).reverse()
  }

  async function deliverOne(row) {
    const p = row.payload
    const request = leadSummary(p, await questionsOf(row.chat_id))
    return db.transaction(async (tx) => {
      const existing = await tx.query('select id from leads where idempotency_key = $1', [row.id])
      let leadId = existing.rows[0]?.id
      if (!leadId) {
        const { rows: [b] } = await tx.query('select tenant_id, time_zone from businesses where id = $1', [row.business_id])
        const due = nextBusinessDay(todayIn(b.time_zone))
        const nextAction = NEXT_ACTION[p.kind] ?? NEXT_ACTION.demo_request
        await lockCustomer(tx, row.business_id, digits(p.phone) ?? p.email ?? row.id)
        const known = await sameCustomer(tx, { businessId: row.business_id, phones: [p.phone], email: p.email ?? null })
        const again = Boolean(known?.open)
        if (again) {
          leadId = known.id
          // A complaint stays on top; a wish to talk to someone is one more message on a request that stands.
          const replaces = p.kind !== 'handoff' && known.next_action !== COMPLAINT_NEXT_ACTION
          await joinLead(tx, known, { contact: p, request, nextAction, due, replaces, how: 'wrote again in the website chat' })
        } else {
          const { rows: [lead] } = await tx.query(
            `insert into leads (business_id, channel, contact_name, contact_email, contact_phone, request,
                                status, next_action, due_date, idempotency_key)
             values ($1, 'chat', $2, $3, $4, $5, 'new', $6, $7, $8)
             returning id`,
            [row.business_id, p.name, p.email ?? null, p.phone ?? null, request, nextAction, due, row.id],
          )
          leadId = lead.id
          if (known) await addNote(tx, leadId, `This customer has an earlier lead: ${known.ref}.`)
        }
        await tx.query(
          `insert into activity_log (tenant_id, business_id, action, entity_type, entity_id, details)
           values ($1, $2, $3, 'lead', $4, $5)`,
          [b.tenant_id, row.business_id, again ? 'lead.called_again' : 'lead.created', leadId, JSON.stringify({ channel: 'chat', source: 'website_agent', kind: p.kind, consent: true, plans: p.recommendation?.planCodes ?? [] })],
        )
        await enqueueNotifications(tx, { userIds: await staffOf(tx, row.business_id), kind: 'lead.new', leadId, businessId: row.business_id })
        await leadMailer?.enqueue(tx, { leadId, businessId: row.business_id, kind: p.kind, again })
      }
      await tx.query(`update agent_outbox set status = 'delivered', lead_id = $2, attempts = attempts + 1, last_error = null where id = $1`, [row.id, leadId])
      return leadId
    })
  }

  async function failed(row, err) {
    const attempt = row.attempts + 1
    const review = attempt >= MAX_ATTEMPTS
    const code = String(err?.code ?? err?.name ?? 'error').slice(0, 100)
    await db.query(`update agent_outbox set status = $2, attempts = $3, last_error = $4, due_at = $5 where id = $1`, [
      row.id,
      review ? 'review' : 'pending',
      attempt,
      code,
      new Date(now() + (RETRY_DELAYS_MS[attempt - 1] ?? 0)).toISOString(),
    ])
    if (review) {
      await db.query(
        `insert into activity_log (tenant_id, business_id, action, entity_type, entity_id, level, details)
         select tenant_id, id, 'agent.request_failed', 'agent_outbox', $2, 'error', $3 from businesses where id = $1`,
        [row.business_id, row.id, JSON.stringify({ kind: row.kind, attempts: attempt, error: code })],
      )
    }
    log(`website agent: ${row.kind} not delivered yet (attempt ${attempt}, ${code})${review ? '; waiting for review' : ''}`)
  }

  /** Delivers every request that is due. Safe to call often; one run at a time. Returns how many were delivered. */
  async function deliverPending() {
    if (running) return running
    running = (async () => {
      const { rows } = await db.query(
        `select id, chat_id, business_id, kind, payload, attempts from agent_outbox
          where status = 'pending' and due_at <= $1 order by created_at limit 20`,
        [new Date(now()).toISOString()],
      )
      let delivered = 0
      for (const row of rows) {
        try {
          await deliverOne(row)
          delivered++
        } catch (err) {
          await failed(row, err)
        }
      }
      if (delivered) {
        notifier?.kick()
        leadMailer?.kick()
      }
      return delivered
    })()
    try {
      return await running
    } finally {
      running = null
    }
  }

  const kick = () => {
    deliverPending().catch((err) => log(`website agent: outbox run failed (${err?.code ?? err?.name ?? 'error'})`))
  }

  return { deliverPending, kick }
}
