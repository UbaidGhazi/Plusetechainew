import { isOverdue, todayIn } from '@pulse/shared'
import { sendError } from '../errors.js'

const signedIn = ['staff', 'admin']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * The first business-scoped reads (Section 5). They prove the scope rules that every later
 * endpoint follows: staff see only their memberships' businesses, admins see all, and a record
 * outside the user's businesses is "not found" (acceptance test 7). Section 6 adds the lead list
 * and edits next to GET /api/leads/:id.
 */
export default async function scopedRoutes(app) {
  const { db } = app

  app.get('/api/tenant', { config: { access: signedIn } }, async (request, reply) => {
    if (request.user.role === 'admin') return sendError(reply, 404) // admins have no tenant
    const ids = request.scope.businessIds
    const first = request.businesses[0]
    const { rows: businesses } = await db.query(
      `select id, tenant_id as "tenantId", name, time_zone as "timeZone", hours,
              callback_inbox as "callbackInbox", fallback_destination as "fallbackDestination"
         from businesses where id = any($1::uuid[]) order by name`,
      [ids],
    )
    const { rows: channels } = await db.query(
      `select id, business_id as "businessId", kind, state, monthly_limit as "monthlyLimit",
              allowed_domains as "allowedDomains", phone_number as "phoneNumber"
         from channels where business_id = any($1::uuid[]) order by kind`,
      [ids],
    )
    return {
      id: first.tenantId,
      name: first.tenantName,
      status: first.tenantStatus,
      businesses: businesses.map((b) => ({ ...b, channels: channels.filter((c) => c.businessId === b.id) })),
    }
  })

  app.get('/api/leads/:id', { config: { access: signedIn } }, async (request, reply) => {
    const { id } = request.params
    if (!UUID.test(id)) return sendError(reply, 404)
    const { rows } = await db.query(
      `select l.id, l.ref, l.business_id as "businessId", b.name as "businessName", b.time_zone as "timeZone",
              l.channel, l.contact_name, l.contact_email, l.contact_phone, l.request,
              l.owner_id as "ownerId", u.name as "ownerName", l.status, l.next_action as "nextAction",
              l.due_date::text as "dueDate", l.created_at as "createdAt", l.updated_at as "updatedAt", l.version
         from leads l join businesses b on b.id = l.business_id left join users u on u.id = l.owner_id
        where l.id = $1`,
      [id],
    )
    const row = rows[0]
    // Same answer for "does not exist" and "belongs to another business".
    if (!row || !request.inScope(row.businessId)) return sendError(reply, 404)
    const { timeZone, contact_name: name, contact_email: email, contact_phone: phone, ...lead } = row
    return {
      ...lead,
      contact: { name, email, phone },
      overdue: isOverdue(lead, todayIn(timeZone)),
      createdAt: new Date(lead.createdAt).toISOString(),
      updatedAt: new Date(lead.updatedAt).toISOString(),
    }
  })
}
