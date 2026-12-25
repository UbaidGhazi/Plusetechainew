"""Usage per business per billing cycle (spec 11, 12). The cycle follows the business's billing day, and an event counts
on the day it happened in the business's own time zone. Allowances reset every cycle; nothing carries over.

The limit is, in order: the channel's own cap (set per business by an admin), the allowance agreed for the account (a
100-minute pilot), or the allowance of the plan version the business is on.
"""

import asyncio
from datetime import date, timedelta

from .shared import DATA
from .when import today_in

WARN_RATIO = DATA["USAGE_WARN_RATIO"]


def cycle_for(day: str, billing_day: int):
    """The billing cycle containing a YYYY-MM-DD day: from the billing day (1 to 28) to the day before the next one."""
    d = date.fromisoformat(day)
    start = (d if d.day >= billing_day else d.replace(day=1) - timedelta(days=1)).replace(day=billing_day)
    following = (start.replace(day=1) + timedelta(days=32)).replace(day=billing_day)
    return {"start": start.isoformat(), "end": (following - timedelta(days=1)).isoformat()}


def previous_cycle(day, billing_day):
    start = date.fromisoformat(cycle_for(day, billing_day)["start"])
    return cycle_for((start - timedelta(days=1)).isoformat(), billing_day)


def cycle_of(spec, time_zone, billing_day, now):
    """spec: "current", "previous" or any day inside the cycle."""
    today = today_in(time_zone, now)
    if spec == "previous":
        return previous_cycle(today, billing_day)
    return cycle_for(today if spec == "current" else spec, billing_day)


def rounded(n):
    """Two decimals, as stored; whole numbers without a fraction."""
    n = round(float(n), 2)
    return int(n) if n.is_integer() else n


async def usage_rows(db, now, business_ids=None, cycle="current"):
    """What each business used in a cycle, with its limits. business_ids None: every business."""
    businesses = await db.query(
        f"""select b.id, b.name, b.tenant_id, b.time_zone, coalesce(s.billing_day, t.billing_day) as billing_day,
                   coalesce(p.allowances, '{{}}') || t.allowances as allowances
              from businesses b join tenants t on t.id = b.tenant_id
              left join subscriptions s on s.business_id = b.id
              left join plans p on p.code = s.plan_code and p.version = s.plan_version
             {"" if business_ids is None else "where b.id = any($1::uuid[])"}
             order by b.name""", [] if business_ids is None else [business_ids])
    if not businesses:
        return []
    ids = [b["id"] for b in businesses]
    cycles = [cycle_of(cycle, b["time_zone"], b["billing_day"], now) for b in businesses]
    sums, channels = await asyncio.gather(
        db.query(
            """select c.business_id, e.kind, sum(e.quantity) as n
                 from unnest($1::uuid[], $2::date[], $3::date[]) as c(business_id, start_day, end_day)
                 join businesses b on b.id = c.business_id
                 join usage_events e on e.business_id = c.business_id
                  and (e.occurred_at at time zone b.time_zone)::date between c.start_day and c.end_day
                group by c.business_id, e.kind""", [ids, [c["start"] for c in cycles], [c["end"] for c in cycles]]),
        db.query("select business_id, kind, state, monthly_limit from channels where business_id = any($1::uuid[]) order by kind", [ids]))
    used = {(s["business_id"], s["kind"]): rounded(s["n"]) for s in sums}

    rows = []
    for b, c in zip(businesses, cycles, strict=True):
        own = {ch["kind"]: ch for ch in channels if ch["business_id"] == b["id"]}
        row = {"businessId": b["id"], "businessName": b["name"], "tenantId": b["tenant_id"], "cycleStart": c["start"], "cycleEnd": c["end"]}
        for channel, kind, name, allowance in (("voice", "voice_minutes", "voiceMinutes", "voiceMinutes"),
                                               ("web_chat", "chat_session", "chatSessions", "chatSessions"),
                                               ("whatsapp", "wa_conversation", "waConversations", "waConversations")):
            if channel == "whatsapp" and channel not in own:
                continue  # no WhatsApp number, no WhatsApp meter
            cap = own.get(channel, {}).get("monthly_limit")
            row[f"{name}Used"] = used.get((b["id"], kind), 0)
            row[f"{name}Limit"] = cap if cap is not None else b["allowances"].get(allowance)
        rows.append({**row, "channels": [{"kind": ch["kind"], "state": ch["state"]} for ch in channels if ch["business_id"] == b["id"]]})
    return rows


def near_limit(row):
    """True when any metered allowance is at 80% or more."""
    return any(row.get(f"{k}Limit") and row[f"{k}Used"] >= row[f"{k}Limit"] * WARN_RATIO
               for k in ("voiceMinutes", "chatSessions", "waConversations"))
