"""Activity log writes. No personal data in details (spec 14): counts, reasons and ids only."""

import json


async def log_activity(q, action, business_id=None, tenant_id=None, actor_id=None, entity_type=None, entity_id=None,
                       level="info", **details):
    """One entry. q: the database or a transaction. The account is looked up from the business when it is not given."""
    await q.query(
        """insert into activity_log (tenant_id, business_id, actor_id, action, entity_type, entity_id, level, details)
           values (coalesce($1::uuid, (select tenant_id from businesses where id = $2::uuid)), $2, $3, $4, $5, $6, $7, $8)""",
        [tenant_id, business_id, actor_id, action, entity_type, entity_id, level, json.dumps(details)],
    )


async def log_once_per_cycle(q, action, business_id, **details):
    """Once per business, action, usage kind and billing cycle (details: cycleStart, kind). True when it wrote one."""
    seen = await q.query(
        """select 1 from activity_log
            where business_id = $1 and action = $2 and details->>'cycleStart' = $3
              and coalesce(details->>'kind', '') = coalesce($4, '') limit 1""",
        [business_id, action, details["cycleStart"], details.get("kind")],
    )
    if seen:
        return False
    await log_activity(q, action, business_id, **details)
    return True


def activity_view(r):
    """One entry for the lead history and the admin's activity page (with the actor's name as actor_name)."""
    return {
        "id": r["id"], "action": r["action"], "level": r["level"],
        "actor": {"id": r["actor_id"], "name": r["actor_name"]} if r["actor_id"] else None,
        "tenantId": r["tenant_id"], "businessId": r["business_id"], "entityType": r["entity_type"], "entityId": r["entity_id"],
        "details": r["details"], "createdAt": r["created_at"],
    }
