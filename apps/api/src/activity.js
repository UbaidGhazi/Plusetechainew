// Activity log writes shared by the chat widget and phone receptionist routes.
// No personal data in details (spec 14): counts, reasons and ids only.

/** One activity entry. q: a db or transaction handle. */
export function logActivity(q, { tenantId, businessId, action, entityType, entityId, level = 'info', details = {} }) {
  return q.query(
    `insert into activity_log (tenant_id, business_id, action, entity_type, entity_id, level, details)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [tenantId ?? null, businessId ?? null, action, entityType ?? null, entityId ?? null, level, JSON.stringify(details)],
  )
}

/**
 * Writes an entry once per business, action, usage kind and billing cycle (details.cycleStart),
 * e.g. one 80% warning per business per cycle. Returns true when it wrote one.
 */
export async function logOncePerCycle(q, entry) {
  const { businessId, action, details } = entry
  const seen = await q.query(
    `select 1 from activity_log
      where business_id = $1 and action = $2 and details->>'cycleStart' = $3
        and coalesce(details->>'kind', '') = coalesce($4, '')
      limit 1`,
    [businessId, action, details.cycleStart, details.kind ?? null],
  )
  if (seen.rows.length) return false
  await logActivity(q, entry)
  return true
}
