import { SUBSCRIBER_ROLES } from '@pulse/shared'

const signedIn = SUBSCRIBER_ROLES

/**
 * GET /api/tenant: the staff member's own company with only the businesses they belong to.
 * Lead endpoints are in leads.js.
 */
export default async function scopedRoutes(app) {
  const { db } = app

  app.get('/api/tenant', { config: { access: signedIn } }, async (request) => {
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
}
