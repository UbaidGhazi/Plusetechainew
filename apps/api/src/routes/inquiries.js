import { fieldErrors, inquiryRequestSchema, isSpamTrapFilled, nextBusinessDay, todayIn } from '@pulse/shared'
import { sendError } from '../errors.js'
import { enqueueNotifications, staffOf } from '../notifications.js'

const DUPLICATE_WINDOW_HOURS = 24

/**
 * POST /api/inquiries (spec 9, docs/api.md). Public. One submission makes one lead:
 * - the same idempotency key returns the first result with 200
 * - the same contact and request within 24 hours also returns the first lead with 200
 * - a filled spam trap returns 201 with a dummy reference and stores nothing
 */
export default async function inquiryRoutes(app, { businessId: defaultBusinessId, rateLimit, notifier, leadMailer = null }) {
  app.post(
    '/api/inquiries',
    {
      bodyLimit: 16 * 1024,
      // Public, and other sites (the client-site widget) may post here, so no Origin check.
      config: { rateLimit, access: 'visitor', crossSite: true },
    },
    async (request, reply) => {
      const body = request.body
      if (isSpamTrapFilled(body)) {
        return reply.code(201).send({ leadId: crypto.randomUUID(), reference: 'PL-000000' })
      }

      const parsed = inquiryRequestSchema.safeParse(body)
      if (!parsed.success) return sendError(reply, 422, { fieldErrors: fieldErrors(parsed.error) })
      const input = parsed.data
      const requestText = (input.businessName ? `${input.request}\n\nBusiness: ${input.businessName}` : input.request).slice(0, 1000)

      // A chat widget contact form names its site key; the server finds the business from it.
      let businessId = defaultBusinessId
      let channel = 'web_form'
      if (input.siteKey) {
        const { rows } = await app.db.query(`select business_id from channels where kind = 'web_chat' and site_key = $1`, [input.siteKey])
        if (!rows[0]) return sendError(reply, 404)
        businessId = rows[0].business_id
        channel = 'chat'
      }

      const result = await app.db.transaction(async (tx) => {
        const byKey = await tx.query('select id, ref from leads where idempotency_key = $1', [input.idempotencyKey])
        if (byKey.rows[0]) return { status: 200, lead: byKey.rows[0] }

        const duplicate = await tx.query(
          `select id, ref from leads
           where business_id = $1 and channel = $6 and request = $2
             and ((contact_email is not null and contact_email = $3) or (contact_phone is not null and contact_phone = $4))
             and created_at >= now() - make_interval(hours => $5)
           order by created_at limit 1`,
          [businessId, requestText, input.email ?? null, input.phone ?? null, DUPLICATE_WINDOW_HOURS, channel],
        )
        if (duplicate.rows[0]) return { status: 200, lead: duplicate.rows[0] }

        const business = await tx.query('select tenant_id, time_zone from businesses where id = $1', [businessId])
        if (!business.rows[0]) throw new Error('The inquiry business does not exist (check INQUIRY_BUSINESS_ID)')
        const { tenant_id: tenantId, time_zone: timeZone } = business.rows[0]

        const inserted = await tx.query(
          `insert into leads (business_id, channel, contact_name, contact_email, contact_phone, request,
                              status, next_action, due_date, idempotency_key)
           values ($1, $9, $2, $3, $4, $5, 'new', $6, $7, $8)
           on conflict (idempotency_key) do nothing
           returning id, ref`,
          [
            businessId, input.name, input.email ?? null, input.phone ?? null, requestText,
            input.package ? `Discuss package: ${input.package}` : channel === 'chat' ? 'Reply to chat request' : 'Reply to inquiry',
            nextBusinessDay(todayIn(timeZone)), input.idempotencyKey, channel,
          ],
        )
        if (!inserted.rows[0]) {
          // Same key arrived at the same moment in another request.
          const raced = await tx.query('select id, ref from leads where idempotency_key = $1', [input.idempotencyKey])
          return { status: 200, lead: raced.rows[0] }
        }
        const lead = inserted.rows[0]
        await tx.query(
          `insert into activity_log (tenant_id, business_id, action, entity_type, entity_id, details)
           values ($1, $2, 'lead.created', 'lead', $3, $4)`,
          [tenantId, businessId, lead.id, JSON.stringify({ channel, package: input.package ?? null })],
        )
        // Alert the business's staff (acceptance test 1), in the same transaction as the lead.
        await enqueueNotifications(tx, { userIds: await staffOf(tx, businessId), kind: 'lead.new', leadId: lead.id, businessId })
        // The lead's details by email (LEAD_ALERT_EMAIL), for Deskavo's own inquiries only.
        if (leadMailer && businessId === defaultBusinessId) await leadMailer.enqueue(tx, { leadId: lead.id, businessId, kind: 'inquiry' })
        return { status: 201, lead }
      })

      if (result.status === 201) {
        notifier?.kick()
        leadMailer?.kick()
      }
      return reply.code(result.status).send({ leadId: result.lead.id, reference: result.lead.ref })
    },
  )
}
