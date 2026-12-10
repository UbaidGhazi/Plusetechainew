import { cycleFor, fieldErrors, todayIn, usageQuerySchema } from '@pulse/shared'
import { sendError } from '../errors.js'
import { usageCsv, usageRows } from '../usage.js'

/**
 * GET /api/usage: minutes and chat sessions against the allowance, per business, for one cycle.
 * Owners and business staff see their own businesses (where the plan opens Usage); admins see all of
 * them, one account (tenantId) or one business (businessId). format=csv exports.
 */
export default async function usageRoutes(app, { now = () => Date.now() }) {
  app.get('/api/usage', { config: { access: ['admin', 'owner', 'business_staff'], screen: 'usage' } }, async (request, reply) => {
    const parsed = usageQuerySchema.safeParse(request.query ?? {})
    if (!parsed.success) return sendError(reply, 400, { fieldErrors: fieldErrors(parsed.error) })
    const query = parsed.data
    if (query.businessId && !request.inScope(query.businessId)) return sendError(reply, 404)
    // Export by customer is an admin view; anyone else asking for an account gets "not found".
    if (query.tenantId && request.user.role !== 'admin') return sendError(reply, 404)

    let businessIds = query.businessId ? [query.businessId] : request.scope.all ? null : request.scope.businessIds
    if (query.tenantId && !query.businessId) {
      const { rows: owned } = await app.db.query('select id from businesses where tenant_id = $1', [query.tenantId])
      businessIds = owned.map((b) => b.id)
    }
    const rows = await usageRows(app.db, { businessIds, cycle: query.cycle, now: new Date(now()) })
    const cycle = rows[0] ? { start: rows[0].cycleStart, end: rows[0].cycleEnd } : cycleFor(todayIn('America/Toronto', new Date(now())), 1)

    if (query.format === 'csv') {
      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="usage-${cycle.start}.csv"`)
        .header('Cache-Control', 'no-store')
        .send(usageCsv(rows))
    }
    return { cycle, rows }
  })
}
