// Staff alerts (spec 11: "Assigning an owner sends a notification"; acceptance test 1: "alert").
//
// enqueueNotifications() runs inside the transaction that assigns the lead or creates it, so an
// alert exists exactly when the change does. The notifier sends pending alerts afterwards and
// retries failures with a growing delay; every failure is written to the activity log
// (notification.failed), and a later success to notification.retried.
//
// A sender has one method: send({ to, name, kind, leadRef, businessName }) -> Promise.
// No email provider is chosen yet, so the default dev sender sends nothing.

export const MAX_ATTEMPTS = 3
const RETRY_DELAYS_MS = [60_000, 5 * 60_000] // after the 1st and 2nd failure

export function createDevSender(log = () => {}) {
  return {
    name: 'dev',
    async send({ kind }) {
      // No address, name or lead details in logs (spec 14).
      log(`dev notifier: ${kind} alert marked sent (no email provider in dev)`)
    },
  }
}

/** Inserts one pending alert per user. tx: a db or transaction handle. */
export async function enqueueNotifications(tx, { userIds, kind, leadId, businessId }) {
  const ids = [...new Set(userIds.filter(Boolean))]
  if (!ids.length) return 0
  await tx.query(
    `insert into notifications (user_id, kind, lead_id, business_id)
     select u, $2, $3, $4 from unnest($1::uuid[]) as u`,
    [ids, kind, leadId, businessId],
  )
  return ids.length
}

/** Active staff of a business: who hears about a new inquiry. */
export async function staffOf(tx, businessId) {
  const { rows } = await tx.query(
    `select u.id from memberships m join users u on u.id = m.user_id
      where m.business_id = $1 and u.status = 'active' and u.role <> 'admin' and u.notify_email`,
    [businessId],
  )
  return rows.map((r) => r.id)
}

export function createNotifier({ db, sender = createDevSender(), now = () => Date.now(), onError = () => {} }) {
  let running = null

  async function deliverOne(n) {
    const attempt = n.attempts + 1
    const base = {
      tenant_id: n.tenant_id,
      business_id: n.business_id,
      entity_id: n.lead_id,
    }
    const log = (action, level, details) =>
      db.query(
        `insert into activity_log (tenant_id, business_id, action, entity_type, entity_id, level, details)
         values ($1, $2, $3, 'lead', $4, $5, $6)`,
        [base.tenant_id, base.business_id, action, base.entity_id, level, JSON.stringify(details)],
      )
    try {
      await sender.send({ to: n.email, name: n.name, kind: n.kind, leadRef: n.ref, businessName: n.business_name })
      await db.query(`update notifications set status = 'sent', attempts = $2, sent_at = $3, last_error = null where id = $1`, [
        n.id,
        attempt,
        new Date(now()).toISOString(),
      ])
      if (attempt > 1) await log('notification.retried', 'info', { kind: n.kind, channel: n.channel, attempt, delivered: true })
    } catch (err) {
      const willRetry = attempt < MAX_ATTEMPTS
      const code = String(err?.code ?? err?.name ?? 'send_failed').slice(0, 100)
      await db.query(
        `update notifications set status = $2, attempts = $3, last_error = $4, next_attempt_at = $5 where id = $1`,
        [n.id, willRetry ? 'pending' : 'failed', attempt, code, new Date(now() + (RETRY_DELAYS_MS[attempt - 1] ?? 0)).toISOString()],
      )
      await log('notification.failed', willRetry ? 'warning' : 'error', { kind: n.kind, channel: n.channel, attempt, willRetry })
    }
  }

  /** Sends every alert that is due. Safe to call often; one run at a time. */
  async function deliverPending() {
    if (running) return running
    running = (async () => {
      const { rows } = await db.query(
        `select n.id, n.kind, n.channel, n.attempts, n.lead_id, n.business_id, u.email, u.name, l.ref,
                b.name as business_name, b.tenant_id
           from notifications n
           join users u on u.id = n.user_id
           join leads l on l.id = n.lead_id
           join businesses b on b.id = n.business_id
          where n.status = 'pending' and n.next_attempt_at <= $1
          order by n.created_at limit 50`,
        [new Date(now()).toISOString()],
      )
      for (const n of rows) await deliverOne(n)
      return rows.length
    })()
    try {
      return await running
    } finally {
      running = null
    }
  }

  /** Starts a delivery run without waiting for it (after a request commits). */
  const kick = () => {
    deliverPending().catch(onError)
  }

  return { deliverPending, kick, sender }
}
