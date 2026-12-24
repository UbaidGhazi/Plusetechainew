import { cycleFor, previousCycle, todayIn, toCsv, USAGE_WARN_RATIO } from '@pulse/shared'

// Usage per business per billing cycle (spec 11, 12). The cycle follows the business's billing day,
// and an event counts on the day it happened in the business's own time zone. Allowances reset
// every cycle; nothing carries over. The limit is, in order: the channel's own cap (set per business
// by an admin), the allowance agreed for the account (e.g. a 100-minute pilot), or the allowance of
// the plan version the business is on. The phone and chat services enforce the same limit.

/** The cycle asked for ('current', 'previous' or any date inside it) for one business. */
export function cycleOf(spec, { timeZone, billingDay }, now) {
  const today = todayIn(timeZone, now)
  if (spec === 'current') return cycleFor(today, billingDay)
  if (spec === 'previous') return previousCycle(today, billingDay)
  return cycleFor(spec, billingDay)
}

/**
 * usageRowSchema rows for the given business ids (all businesses when ids is null).
 * Rounded to two decimals, as stored.
 */
export async function usageRows(db, { businessIds = null, cycle = 'current', now = new Date() } = {}) {
  const { rows: businesses } = await db.query(
    `select b.id, b.name, b.tenant_id, b.time_zone, coalesce(s.billing_day, t.billing_day) as billing_day,
            coalesce(p.allowances, '{}') || t.allowances as allowances
       from businesses b join tenants t on t.id = b.tenant_id
       left join subscriptions s on s.business_id = b.id
       left join plans p on p.code = s.plan_code and p.version = s.plan_version
      ${businessIds ? 'where b.id = any($1::uuid[])' : ''}
      order by b.name`,
    businessIds ? [businessIds] : [],
  )
  if (!businesses.length) return []

  const cycles = businesses.map((b) => cycleOf(cycle, { timeZone: b.time_zone, billingDay: b.billing_day }, now))
  const ids = businesses.map((b) => b.id)
  const [{ rows: sums }, { rows: channels }] = await Promise.all([db.query(
    `select c.business_id,
            coalesce(sum(e.quantity) filter (where e.kind = 'voice_minutes'), 0)::float as voice,
            coalesce(sum(e.quantity) filter (where e.kind = 'chat_session'), 0)::float as chat,
            coalesce(sum(e.quantity) filter (where e.kind = 'wa_conversation'), 0)::float as wa
       from unnest($1::uuid[], $2::date[], $3::date[]) as c(business_id, start_day, end_day)
       join businesses b on b.id = c.business_id
       left join usage_events e on e.business_id = c.business_id
        and (e.occurred_at at time zone b.time_zone)::date between c.start_day and c.end_day
      group by c.business_id`,
    [ids, cycles.map((c) => c.start), cycles.map((c) => c.end)],
  ), db.query(
    `select business_id, kind, state, monthly_limit from channels where business_id = any($1::uuid[]) order by kind`,
    [ids],
  )])

  const round = (n) => Math.round(Number(n) * 100) / 100
  return businesses.map((b, i) => {
    const sum = sums.find((s) => s.business_id === b.id) ?? { voice: 0, chat: 0, wa: 0 }
    const own = channels.filter((c) => c.business_id === b.id)
    const wa = own.some((c) => c.kind === 'whatsapp')
    const cap = (kind, allowance) => own.find((c) => c.kind === kind)?.monthly_limit ?? b.allowances?.[allowance] ?? null
    return {
      businessId: b.id,
      businessName: b.name,
      tenantId: b.tenant_id,
      cycleStart: cycles[i].start,
      cycleEnd: cycles[i].end,
      voiceMinutesUsed: round(sum.voice),
      voiceMinutesLimit: cap('voice', 'voiceMinutes'),
      chatSessionsUsed: round(sum.chat),
      chatSessionsLimit: cap('web_chat', 'chatSessions'),
      ...(wa ? { waConversationsUsed: round(sum.wa), waConversationsLimit: cap('whatsapp', 'waConversations') } : {}),
      channels: own.map((c) => ({ kind: c.kind, state: c.state })),
    }
  })
}

/** True when any metered allowance is at 80% or more. */
export const nearLimit = (r) =>
  (r.voiceMinutesLimit != null && r.voiceMinutesLimit > 0 && r.voiceMinutesUsed >= r.voiceMinutesLimit * USAGE_WARN_RATIO) ||
  (r.chatSessionsLimit != null && r.chatSessionsLimit > 0 && r.chatSessionsUsed >= r.chatSessionsLimit * USAGE_WARN_RATIO) ||
  (r.waConversationsLimit != null && r.waConversationsLimit > 0 && r.waConversationsUsed >= r.waConversationsLimit * USAGE_WARN_RATIO)

export const usageCsv = (rows) =>
  toCsv(rows, [
    ['Business', (r) => r.businessName],
    ['Cycle start', (r) => r.cycleStart],
    ['Cycle end', (r) => r.cycleEnd],
    ['Voice minutes used', (r) => r.voiceMinutesUsed],
    ['Voice minutes limit', (r) => r.voiceMinutesLimit],
    ['Chat sessions used', (r) => r.chatSessionsUsed],
    ['Chat sessions limit', (r) => r.chatSessionsLimit],
    ['WhatsApp conversations used', (r) => r.waConversationsUsed ?? ''],
    ['WhatsApp conversations limit', (r) => r.waConversationsLimit ?? ''],
  ])
