"""Reading leads: the SQL and shape shared by the Leads screens, the overviews and the exports."""

from datetime import date, timedelta

# The due date has passed in the business's own time zone and the lead is not Booked or Closed. Never stored.
OVERDUE = """(l.due_date is not null and l.status not in ('booked', 'closed')
  and l.due_date < (now() at time zone b.time_zone)::date)"""
FROM = "from leads l join businesses b on b.id = l.business_id left join users u on u.id = l.owner_id"
SELECT = f"""select l.id, l.ref, l.business_id, b.name as business_name, b.tenant_id, l.channel, l.contact_name, l.contact_email,
       l.contact_phone, l.request, l.owner_id, u.name as owner_name, l.status, l.next_action, l.due_date::text as due_date,
       l.created_at, l.updated_at, l.version, {OVERDUE} as overdue {FROM}"""


def lead_view(r):
    return {
        "id": r["id"], "ref": r["ref"], "businessId": r["business_id"], "businessName": r["business_name"], "channel": r["channel"],
        "contact": {"name": r["contact_name"], "email": r["contact_email"], "phone": r["contact_phone"]},
        "request": r["request"], "ownerId": r["owner_id"], "ownerName": r["owner_name"], "status": r["status"],
        "nextAction": r["next_action"], "dueDate": r["due_date"], "overdue": r["overdue"],
        "createdAt": r["created_at"], "updatedAt": r["updated_at"], "version": r["version"],
    }


async def lead_stats(db, today, time_zone):
    """For the admin overview: this month against last month, this month's leads by status and source, and the
    follow-ups due this week (Sunday to Saturday). A month's booked count is of the leads that came in that month."""
    month = "(date_trunc('month', l.created_at at time zone $2) = date_trunc('month', $1::timestamp))"
    before = "(date_trunc('month', l.created_at at time zone $2) = date_trunc('month', $1::timestamp) - interval '1 month')"
    source = "from leads l join businesses b on b.id = l.business_id"
    day = date.fromisoformat(today)
    start = day - timedelta(days=day.isoweekday() % 7)
    [totals], groups, items = await db.together([
        (f"""select count(*) filter (where {month})::int as "thisMonth",
                    count(*) filter (where {before})::int as "lastMonth",
                    count(*) filter (where {month} and l.status = 'booked')::int as "bookedThisMonth",
                    count(*) filter (where {before} and l.status = 'booked')::int as "bookedLastMonth",
                    count(*) filter (where l.status not in ('booked', 'closed'))::int as open,
                    count(*) filter (where {OVERDUE})::int as overdue {source}""", [today, time_zone]),
        (f"select l.status, l.channel, count(*)::int as n {source} where {month} group by l.status, l.channel", [today, time_zone]),
        (f"""select l.id, l.ref, l.contact_name as "contactName", coalesce(nullif(l.next_action, ''), l.request) as what,
                    b.name as "businessName", l.due_date::text as "dueDate"
               {source} where l.status not in ('booked', 'closed') and l.due_date between $1::date and $2::date
              order by l.due_date, l.created_at, l.ref limit 100""", [start.isoformat(), (start + timedelta(days=6)).isoformat()]),
    ])

    def total(key):
        out = {}
        for g in groups:
            out[g[key]] = out.get(g[key], 0) + g["n"]
        return out

    return {"leads": {**totals, "byStatus": total("status"), "byChannel": total("channel")},
            "followUps": {"today": today, "start": start.isoformat(), "items": items}}
