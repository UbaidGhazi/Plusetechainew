import { cycleFor, fieldErrors, todayIn, usageQuerySchema } from '@pulse/shared'
import { sendError } from '../errors.js'
import { usageCsv, usageRows } from '../usage.js'

/**
 * GET /api/usage: minutes and chat sessions against the allowance, per business, for one cycle.
 * Staff see their own businesses; admins see all of them or one (businessId). format=csv exports.
 */
export default async function usageRoutes(app, { now = () => Date.now() }) {
  app.get('/api/usage', { config: { access: ['staff', 'admin'] } }, async (request, reply) => {
    const parsed = usageQuerySchema.safeParse(request.query ?? {})
    if (!parsed.success) return sendError(reply, 400, { fieldErrors: fieldErrors(parsed.error) })
    const query = parsed.data
    if (query.businessId && !request.inScope(query.businessId)) return sendError(reply, 404)

    const businessIds = query.businessId ? [query.businessId] : request.scope.all ? null : request.scope.businessIds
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
