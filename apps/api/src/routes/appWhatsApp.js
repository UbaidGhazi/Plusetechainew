import QRCode from 'qrcode'
import { z } from 'zod'
import { fieldErrors } from '@pulse/shared'
import { sendError } from '../errors.js'
import { usageRows } from '../usage.js'

// The owner's WhatsApp screen (plan Section 12, step 9): link the business's WhatsApp number by
// scanning a QR code, see whether it is linked, and choose whether the assistant answers or the team
// answers alone. Owners only. The number itself is added by Deskavo (admin, step 8).
//
// The QR code comes from the gateway and lives in memory for about a minute (whatsapp/linkCodes.js);
// it is sent to the browser as an SVG picture and never stored or logged.

const owner = { access: ['owner'], screen: 'whatsapp' }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** on: the assistant answers. fallback: the team answers; the assistant only says they will reply. */
export const whatsappAssistantSchema = z.object({ assistant: z.enum(['on', 'fallback'], 'Choose who answers.') })

export default async function appWhatsAppRoutes(app, { now = () => Date.now() }) {
  const { db } = app

  async function numbersOf(businessIds) {
    const { rows } = await db.query(
      `select c.id, c.business_id as "businessId", b.name as "businessName", c.phone_number as "phoneNumber", c.state,
              c.link_status as "linkStatus", c.link_seen_at as "linkSeenAt",
              (select count(*)::int from leads l where l.business_id = b.id and l.channel = 'whatsapp' and l.status = 'new') as "newLeads"
         from channels c join businesses b on b.id = c.business_id
        where c.kind = 'whatsapp' and c.business_id = any($1::uuid[])
        order by b.name`,
      [businessIds],
    )
    return rows
  }

  app.get('/api/app/whatsapp', { config: owner }, async (request) => {
    const numbers = await numbersOf(request.scope.businessIds)
    const usage = numbers.length ? await usageRows(db, { businessIds: numbers.map((n) => n.businessId), now: new Date(now()) }) : []
    const items = []
    for (const n of numbers) {
      const code = n.linkStatus === 'connected' ? null : app.waLinkCodes.get(n.id)
      const u = usage.find((x) => x.businessId === n.businessId)
      items.push({
        businessId: n.businessId,
        businessName: n.businessName,
        phoneNumber: n.phoneNumber,
        assistant: n.state, // on, fallback, or off (Deskavo turned it off)
        linkStatus: n.linkStatus,
        linkSeenAt: n.linkSeenAt,
        qr: code ? { svg: await QRCode.toString(code.qr, { type: 'svg', margin: 1, errorCorrectionLevel: 'L' }), at: new Date(code.at).toISOString() } : null,
        conversationsUsed: u?.waConversationsUsed ?? 0,
        conversationsLimit: u?.waConversationsLimit ?? null,
        newLeads: n.newLeads,
      })
    }
    return { items }
  })

  app.patch('/api/app/whatsapp/:businessId', { config: owner }, async (request, reply) => {
    const { businessId } = request.params
    if (!UUID.test(businessId) || !request.scope.businessIds.includes(businessId)) return sendError(reply, 404)
    const parsed = whatsappAssistantSchema.safeParse(request.body ?? {})
    if (!parsed.success) return sendError(reply, 422, { fieldErrors: fieldErrors(parsed.error) })
    const to = parsed.data.assistant
    const result = await db.transaction(async (tx) => {
      const { rows } = await tx.query(`select id, state from channels where business_id = $1 and kind = 'whatsapp' for update`, [businessId])
      const c = rows[0]
      if (!c) return { status: 404 }
      // Off is Deskavo's decision (admin); the owner cannot switch it back on.
      if (c.state === 'off') return { status: 409, message: 'Deskavo has turned WhatsApp off for this business. Contact Deskavo to turn it back on.' }
      if (c.state === to) return { status: 204 }
      await tx.query('update channels set state = $2, updated_at = now() where id = $1', [c.id, to])
      await tx.query(
        `insert into activity_log (tenant_id, business_id, actor_id, action, entity_type, entity_id, details)
         values ($1, $2, $3, 'channel.state_changed', 'channel', $4, $5)`,
        [request.user.tenantId, businessId, request.user.id, c.id, JSON.stringify({ kind: 'whatsapp', from: c.state, to, by: 'owner' })],
      )
      return { status: 204 }
    })
    if (result.status === 204) return reply.code(204).send()
    return sendError(reply, result.status, result.message ? { message: result.message } : undefined)
  })
}
