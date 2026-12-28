"""Revenue for the admin overview, in C$ cents: what the plans are worth (each account's monthly rate and setup fee, as the
admin set them) and what Stripe took by card. Deskavo's own account is left out. An account counts from its activation date
until it is cancelled; one that is still setting up counts once it pays by card; a suspended one, or one at C$0 (a test), does not count."""

import asyncio

from .shared import plan_by_code

ON = "(t.status = 'active' or (t.status = 'onboarding' and t.stripe_subscription_id is not null))"
PAYING = f"""not t.internal and t.monthly_rate_cents > 0 and t.activation_date <= $1::date
  and ({ON} or (t.status = 'cancelled' and t.cancelled_at > $1::date))"""


async def _series(db, today, unit):
    """Monthly recurring revenue at the end of each of the last 12 weeks (Monday to Sunday) or months."""
    return await db.query(
        f"""with periods as (
              select p::date as start, least((p + interval '1 {unit}' - interval '1 day')::date, $1::date) as last
                from generate_series(date_trunc('{unit}', $1::date) - interval '11 {unit}s', date_trunc('{unit}', $1::date),
                                     interval '1 {unit}') p)
            select p.start::text as start,
                   coalesce((select sum(t.monthly_rate_cents) from tenants t
                              where not t.internal and t.activation_date <= p.last
                                and ({ON} or (t.status = 'cancelled' and t.cancelled_at > p.last))), 0)::int as "mrrCents",
                   (select count(*) from tenants t where not t.internal and t.monthly_rate_cents > 0 and ({ON} or t.status <> 'onboarding')
                       and t.activation_date between p.start and p.last)::int as "newAccounts"
              from periods p order by p.start""", [today])


async def card_revenue(db, today, time_zone, test):
    """What customers paid by card: real payments, or the test ones while Stripe is in test mode."""
    this_month = "date_trunc('month', (p.paid_at at time zone $2)::date) = date_trunc('month', $1::date)"
    [r] = await db.query(
        f"""select coalesce(sum(p.amount_cents) filter (where {this_month}), 0)::int as "thisMonthCents",
                   coalesce(sum(p.setup_cents) filter (where {this_month}), 0)::int as "setupThisMonthCents",
                   coalesce(sum(p.amount_cents), 0)::int as "totalCents"
              from card_payments p
             where p.test = $3 and (exists (select 1 from tenants t where t.stripe_customer_id = p.customer_id)
                                 or exists (select 1 from plan_requests r where r.stripe_customer_id = p.customer_id))""",
        [today, time_zone, test])
    return {**r, "test": test}


async def revenue_summary(db, today):
    this_month = "date_trunc('month', t.activation_date) = date_trunc('month', $1::date)"
    ([totals], by_plan), weekly, monthly = await asyncio.gather(db.together([
        (f"""select coalesce(sum(t.monthly_rate_cents), 0)::int as "mrrCents", count(*)::int as accounts,
                    coalesce(sum(t.setup_fee_cents) filter (where {this_month}), 0)::int as "setupFeesThisMonthCents",
                    count(*) filter (where {this_month})::int as "newThisMonth",
                    (select count(*) from businesses b join tenants t on t.id = b.tenant_id where {PAYING})::int as "payingBusinesses"
               from tenants t where {PAYING}""", [today]),
        (f"""select t.plan_code as "planCode", count(*)::int as accounts,
                    (select count(*) from businesses b join tenants x on x.id = b.tenant_id
                      where x.plan_code = t.plan_code and {PAYING.replace('t.', 'x.')})::int as businesses,
                    sum(t.monthly_rate_cents)::int as "mrrCents"
               from tenants t where {PAYING} group by t.plan_code order by sum(t.monthly_rate_cents) desc, t.plan_code""", [today]),
    ]), _series(db, today, "week"), _series(db, today, "month"))
    return {"currency": "CAD", "basis": "plan_value", **totals,
            "byPlan": [{**p, "planName": (plan_by_code(p["planCode"]) or {"name": p["planCode"]})["name"]} for p in by_plan],
            "weekly": weekly, "monthly": monthly}
