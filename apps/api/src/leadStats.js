import { addDays } from '@pulse/shared'
import { OVERDUE_SQL } from './routes/leads.js'

// Lead figures for the admin overview: this month against last month, this month's leads by status
// and by source, and the follow-ups due this week (Sunday to Saturday). Reads only. A month's
// booked count is of the leads that came in that month and are booked now.

const FOLLOW_UPS_MAX = 100

/** today: 'YYYY-MM-DD' in timeZone. */
export async function leadStats(db, { today, timeZone }) {
  const month = `(date_trunc('month', l.created_at at time zone $2) = date_trunc('month', $1::timestamp))`
  const before = `(date_trunc('month', l.created_at at time zone $2) = date_trunc('month', $1::timestamp) - interval '1 month')`
  const from = `from leads l join businesses b on b.id = l.business_id`
  const start = addDays(today, -new Date(`${today}T00:00:00Z`).getUTCDay())
  const [{ rows: [totals] }, { rows: groups }, { rows: items }] = await Promise.all([db.query(
    `select count(*) filter (where ${month})::int as "thisMonth",
            count(*) filter (where ${before})::int as "lastMonth",
            count(*) filter (where ${month} and l.status = 'booked')::int as "bookedThisMonth",
            count(*) filter (where ${before} and l.status = 'booked')::int as "bookedLastMonth",
            count(*) filter (where l.status not in ('booked', 'closed'))::int as open,
            count(*) filter (where ${OVERDUE_SQL})::int as overdue
       ${from}`,
    [today, timeZone],
  ), db.query(
    `select l.status, l.channel, count(*)::int as n ${from} where ${month} group by l.status, l.channel`,
    [today, timeZone],
  ), db.query(
    `select l.id, l.ref, l.contact_name as "contactName", coalesce(nullif(l.next_action, ''), l.request) as what,
            b.name as "businessName", l.due_date::text as "dueDate"
       ${from} where l.status not in ('booked', 'closed') and l.due_date between $1::date and $2::date
      order by l.due_date, l.created_at limit ${FOLLOW_UPS_MAX}`,
    [start, addDays(start, 6)],
  )])
  const sum = (key) => {
    const out = {}
    for (const g of groups) out[g[key]] = (out[g[key]] ?? 0) + g.n
    return out
  }
  return { leads: { ...totals, byStatus: sum('status'), byChannel: sum('channel') }, followUps: { today, start, items } }
}
