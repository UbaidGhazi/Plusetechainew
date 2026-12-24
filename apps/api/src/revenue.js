import { planByCode } from '@pulse/shared'

// Revenue for the admin overview (docs/leads-revenue-agents-plan.md, part 2).
//
// No payments are recorded (no card processor), so this is what the plans are worth: each account's
// monthly rate and setup fee, in C$ cents, as the admin set them. Deskavo's own (internal) account
// is left out. An account counts from its activation date until it is cancelled; suspended and
// still-onboarding accounts do not count. Accounts cancelled before cancellation dates were kept
// are left out of past figures.

const PAYING = `not t.internal and t.activation_date <= $1::date
  and (t.status = 'active' or (t.status = 'cancelled' and t.cancelled_at > $1::date))`

/** Monthly recurring revenue at the end of each period: 12 weeks (Mon to Sun) or 12 months. */
async function series(db, today, unit) {
  const { rows } = await db.query(
    `with periods as (
       select p::date as start,
              least((p + interval '1 ${unit}' - interval '1 day')::date, $1::date) as last
         from generate_series(date_trunc('${unit}', $1::date) - interval '11 ${unit}s', date_trunc('${unit}', $1::date), interval '1 ${unit}') p
     )
     select p.start::text as start,
            coalesce((select sum(t.monthly_rate_cents) from tenants t
                       where not t.internal and t.activation_date <= p.last
                         and (t.status = 'active' or (t.status = 'cancelled' and t.cancelled_at > p.last))), 0)::int as "mrrCents",
            (select count(*) from tenants t
              where not t.internal and t.status <> 'onboarding' and t.activation_date between p.start and p.last)::int as "newAccounts"
       from periods p order by p.start`,
    [today],
  )
  return rows
}

/** today: 'YYYY-MM-DD'. */
export async function revenueSummary(db, { today }) {
  const [{ rows: [totals] }, { rows: byPlan }, weekly, monthly] = await Promise.all([db.query(
    `select coalesce(sum(t.monthly_rate_cents), 0)::int as "mrrCents",
            count(*)::int as accounts,
            coalesce(sum(t.setup_fee_cents) filter (where date_trunc('month', t.activation_date) = date_trunc('month', $1::date)), 0)::int as "setupFeesThisMonthCents",
            count(*) filter (where date_trunc('month', t.activation_date) = date_trunc('month', $1::date))::int as "newThisMonth",
            (select count(*) from businesses b join tenants t on t.id = b.tenant_id where ${PAYING})::int as "payingBusinesses"
       from tenants t where ${PAYING}`,
    [today],
  ), db.query(
    `select t.plan_code as "planCode", count(*)::int as accounts,
            (select count(*) from businesses b join tenants x on x.id = b.tenant_id
              where x.plan_code = t.plan_code and ${PAYING.replaceAll('t.', 'x.')})::int as businesses,
            sum(t.monthly_rate_cents)::int as "mrrCents"
       from tenants t where ${PAYING}
      group by t.plan_code order by sum(t.monthly_rate_cents) desc, t.plan_code`,
    [today],
  ), series(db, today, 'week'), series(db, today, 'month')])
  return {
    currency: 'CAD',
    basis: 'plan_value', // not payments received
    ...totals,
    byPlan: byPlan.map((p) => ({ ...p, planName: planByCode(p.planCode)?.name ?? p.planCode })),
    weekly,
    monthly,
  }
}
