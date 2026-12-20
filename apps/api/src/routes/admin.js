import {
  activityQuerySchema,
  businessProfileSchema,
  channelUpdateSchema,
  faqSetSchema,
  fieldErrors,
  routingSchema,
  tenantCreateSchema,
  tenantStatusChangeSchema,
  whatsappChannelCreateSchema,
  whatsappDigits,
} from '@pulse/shared'
import { sendError } from '../errors.js'
import { nearLimit, usageRows } from '../usage.js'

// Admin screens (spec 12). Pulse admins only; every change is written to the activity log.

const adminOnly = { access: ['admin'] }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PAGE_SIZE = 50
const NEXT_STATUS = { activate: 'active', suspend: 'suspended', cancel: 'cancelled' }
const STATUS_ACTION = { activate: 'tenant.activated', suspend: 'tenant.suspended', cancel: 'tenant.cancelled' }

const BUSINESS_COLUMNS = `b.id, b.tenant_id as "tenantId", b.name, b.time_zone as "timeZone", b.hours,
  b.callback_inbox as "callbackInbox", b.fallback_destination as "fallbackDestination"`
const CHANNEL_COLUMNS = `c.id, c.business_id as "businessId", c.kind, c.state, c.monthly_limit as "monthlyLimit",
  c.allowed_domains as "allowedDomains", c.phone_number as "phoneNumber",
  c.link_status as "linkStatus", c.link_seen_at as "linkSeenAt"`

export default async function adminRoutes(app, { now = () => Date.now() }) {
  const { db } = app

  const parse = (schema, value, reply, status = 422) => {
    const parsed = schema.safeParse(value ?? {})
    if (!parsed.success) {
      sendError(reply, status, { fieldErrors: fieldErrors(parsed.error) })
      return null
    }
    return parsed.data
  }

  const log = (q, request, { tenantId, businessId = null, action, entityType, entityId, level = 'info', details = {} }) =>
    q.query(
      `insert into activity_log (tenant_id, business_id, actor_id, action, entity_type, entity_id, level, details)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [tenantId, businessId, request.user.id, action, entityType, entityId, level, JSON.stringify(details)],
    )

  async function businessView(q, id) {
    const { rows } = await q.query(`select ${BUSINESS_COLUMNS} from businesses b where b.id = $1`, [id])
    if (!rows[0]) return null
    const { rows: channels } = await q.query(`select ${CHANNEL_COLUMNS} from channels c where c.business_id = $1 order by c.kind`, [id])
    return { ...rows[0], channels }
  }

  /** tenantSchema body, or null. */
  async function tenantView(q, id) {
    if (!UUID.test(id)) return null
    const { rows } = await q.query(
      `select id, name, status, plan_code as "planCode", plan_version as "planVersion",
              setup_fee_cents as "setupFeeCents", monthly_rate_cents as "monthlyRateCents", allowances,
              private_exception as "privateException", activation_date::text as "activationDate",
              billing_day as "billingDay", setup_fee_received as "setupFeeReceived", invoice_status as "invoiceStatus", internal
         from tenants where id = $1`,
      [id],
    )
    if (!rows[0]) return null
    const { rows: businesses } = await q.query(`select ${BUSINESS_COLUMNS} from businesses b where b.tenant_id = $1 order by b.name`, [id])
    const { rows: channels } = await q.query(
      `select ${CHANNEL_COLUMNS} from channels c join businesses b on b.id = c.business_id where b.tenant_id = $1 order by c.kind`,
      [id],
    )
    return { ...rows[0], businesses: businesses.map((b) => ({ ...b, channels: channels.filter((c) => c.businessId === b.id) })) }
  }

  /** The business row (id, tenant_id) if it exists. */
  async function findBusiness(q, id, { lock = false } = {}) {
    if (!UUID.test(id)) return null
    const { rows } = await q.query(`select id, tenant_id from businesses where id = $1 ${lock ? 'for update' : ''}`, [id])
    return rows[0] ?? null
  }

  // ---------- tenants ----------

  app.get('/api/admin/tenants', { config: adminOnly }, async (request) => {
    const q = typeof request.query?.q === 'string' ? request.query.q.trim().slice(0, 120) : ''
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
    const { rows: tenants } = await db.query(
      `select id, name, plan_code as "planCode", status from tenants ${q ? 'where name ilike $1' : ''} order by name`,
      q ? [like] : [],
    )
    if (!tenants.length) return []
    const ids = tenants.map((t) => t.id)
    const { rows: channels } = await db.query(
      `select b.tenant_id, b.name as "businessName", c.kind, c.state
         from channels c join businesses b on b.id = c.business_id
        where b.tenant_id = any($1::uuid[]) order by b.name, c.kind`,
      [ids],
    )
    const { rows: businesses } = await db.query(`select id, tenant_id from businesses where tenant_id = any($1::uuid[])`, [ids])
    const usage = await usageRows(db, { businessIds: businesses.map((b) => b.id), now: new Date(now()) })
    const warned = new Set(usage.filter(nearLimit).map((r) => businesses.find((b) => b.id === r.businessId).tenant_id))
    return tenants.map((t) => ({
      ...t,
      channels: channels.filter((c) => c.tenant_id === t.id).map(({ businessName, kind, state }) => ({ businessName, kind, state })),
      usageWarning: warned.has(t.id),
    }))
  })

  app.post('/api/admin/tenants', { config: adminOnly }, async (request, reply) => {
    const input = parse(tenantCreateSchema, request.body, reply)
    if (!input) return reply

    const tenant = await db.transaction(async (tx) => {
      const plan = await tx.query('select 1 from plans where code = $1 and version = $2', [input.planCode, input.planVersion])
      if (!plan.rows.length) return null
      const { rows } = await tx.query(
        `insert into tenants (name, plan_code, plan_version, setup_fee_cents, monthly_rate_cents, allowances,
                              private_exception, activation_date, billing_day)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
        [
          input.name, input.planCode, input.planVersion, input.setupFeeCents, input.monthlyRateCents,
          JSON.stringify(input.allowances), input.privateException, input.activationDate, input.billingDay,
        ],
      )
      const tenantId = rows[0].id
      for (const b of input.businesses) {
        const { rows: created } = await tx.query(
          'insert into businesses (tenant_id, name, time_zone) values ($1, $2, $3) returning id',
          [tenantId, b.name, b.timeZone],
        )
        // Every business starts with the web form on; voice and chat are added when set up.
        await tx.query(`insert into channels (business_id, kind, state) values ($1, 'form', 'on')`, [created[0].id])
        // The plan the subscriber bought decides which /app screens this business opens.
        await tx.query(
          `insert into subscriptions (business_id, tenant_id, plan_code, plan_version, activation_date, billing_day)
           values ($1, $2, $3, $4, $5, $6)`,
          [created[0].id, tenantId, input.planCode, input.planVersion, input.activationDate, input.billingDay],
        )
      }
      await log(tx, request, {
        tenantId, action: 'tenant.created', entityType: 'tenant', entityId: tenantId,
        details: { planCode: input.planCode, planVersion: input.planVersion, businesses: input.businesses.length },
      })
      return tenantView(tx, tenantId)
    })
    if (!tenant) return sendError(reply, 422, { fieldErrors: { planVersion: ['That package version is not listed.'] } })
    return reply.code(201).send(tenant)
  })

  app.get('/api/admin/tenants/:id', { config: adminOnly }, async (request, reply) => {
    const tenant = await tenantView(db, request.params.id)
    return tenant ?? sendError(reply, 404)
  })

  app.post('/api/admin/tenants/:id/status', { config: adminOnly }, async (request, reply) => {
    const input = parse(tenantStatusChangeSchema, request.body, reply)
    if (!input) return reply
    const to = NEXT_STATUS[input.action]

    const result = await db.transaction(async (tx) => {
      if (!UUID.test(request.params.id)) return { status: 404 }
      const { rows } = await tx.query('select id, status from tenants where id = $1 for update', [request.params.id])
      const tenant = rows[0]
      if (!tenant) return { status: 404 }
      if (tenant.status === to) return { status: 409 }
      // A new account is activated by approving its setup in Approvals, which also switches its channels on.
      if (tenant.status === 'onboarding' && to !== 'cancelled') return { status: 409, message: 'This account is still setting up. Approve its activation request in Approvals, or cancel it.' }

      // cancelled_at dates the end of the account's revenue (admin overview); reactivating clears it.
      await tx.query(`update tenants set status = $2, cancelled_at = case when $2 = 'cancelled' then current_date else null end where id = $1`, [tenant.id, to])
      // Suspending sends live channels to the fallback destination; cancelling turns them all off.
      // Activating leaves channels as they are, so an admin turns each back on on purpose.
      let changed = []
      if (to !== 'active') {
        const { rows: updated } = await tx.query(
          `update channels c set state = $2, updated_at = now()
             from businesses b
            where b.id = c.business_id and b.tenant_id = $1 and ${to === 'suspended' ? `c.state = 'on'` : `c.state <> 'off'`}
           returning c.id`,
          [tenant.id, to === 'suspended' ? 'fallback' : 'off'],
        )
        changed = updated.map((r) => r.id)
      }
      await log(tx, request, {
        tenantId: tenant.id, action: STATUS_ACTION[input.action], entityType: 'tenant', entityId: tenant.id,
        level: to === 'active' ? 'info' : 'warning',
        details: { from: tenant.status, to, reason: input.reason || null, channelsChanged: changed.length },
      })
      return { status: 200, tenant: await tenantView(tx, tenant.id) }
    })

    if (result.status === 404) return sendError(reply, 404)
    if (result.status === 409) return sendError(reply, 409, { message: result.message ?? 'The account is already in that state.' })
    return result.tenant
  })

  // ---------- businesses ----------

  app.patch('/api/admin/businesses/:id', { config: adminOnly }, async (request, reply) => {
    const input = parse(businessProfileSchema, request.body, reply)
    if (!input) return reply
    const view = await db.transaction(async (tx) => {
      const business = await findBusiness(tx, request.params.id, { lock: true })
      if (!business) return null
      await tx.query(
        `update businesses set name = coalesce($2, name), time_zone = coalesce($3, time_zone),
                hours = coalesce($4::jsonb, hours), updated_at = now() where id = $1`,
        [business.id, input.name ?? null, input.timeZone ?? null, input.hours ? JSON.stringify(input.hours) : null],
      )
      await log(tx, request, {
        tenantId: business.tenant_id, businessId: business.id, action: 'business.profile_changed',
        entityType: 'business', entityId: business.id, details: { fields: Object.keys(input) },
      })
      return businessView(tx, business.id)
    })
    return view ?? sendError(reply, 404)
  })

  app.patch('/api/admin/businesses/:id/routing', { config: adminOnly }, async (request, reply) => {
    const input = parse(routingSchema, request.body, reply)
    if (!input) return reply
    const view = await db.transaction(async (tx) => {
      const business = await findBusiness(tx, request.params.id, { lock: true })
      if (!business) return null
      await tx.query(
        'update businesses set callback_inbox = $2, fallback_destination = $3, updated_at = now() where id = $1',
        [business.id, input.callbackInbox, input.fallbackDestination],
      )
      await log(tx, request, {
        tenantId: business.tenant_id, businessId: business.id, action: 'routing.changed',
        entityType: 'business', entityId: business.id, details: { fields: ['callbackInbox', 'fallbackDestination'] },
      })
      return businessView(tx, business.id)
    })
    return view ?? sendError(reply, 404)
  })

  // ---------- FAQs (a new version each time; old versions are kept) ----------

  async function faqsOf(q, businessId) {
    const { rows: sets } = await q.query(
      `select id, version, approver_name as "approverName", approved_at as "approvedAt"
         from faq_sets where business_id = $1 order by version desc`,
      [businessId],
    )
    const versions = sets.map(({ version, approverName, approvedAt }) => ({ version, approverName, approvedAt: new Date(approvedAt).toISOString() }))
    if (!sets.length) return { live: null, versions }
    const { rows: items } = await q.query('select question, answer from faqs where faq_set_id = $1 order by position', [sets[0].id])
    return { live: { ...versions[0], items }, versions }
  }

  app.get('/api/admin/businesses/:id/faqs', { config: adminOnly }, async (request, reply) => {
    const business = await findBusiness(db, request.params.id)
    return business ? faqsOf(db, business.id) : sendError(reply, 404)
  })

  app.put('/api/admin/businesses/:id/faqs', { config: adminOnly }, async (request, reply) => {
    const input = parse(faqSetSchema, request.body, reply)
    if (!input) return reply
    const live = await db.transaction(async (tx) => {
      const business = await findBusiness(tx, request.params.id, { lock: true })
      if (!business) return null
      const { rows } = await tx.query(
        `insert into faq_sets (business_id, version, approver_name, created_by)
         values ($1, (select coalesce(max(version), 0) + 1 from faq_sets where business_id = $1), $2, $3)
         returning id, version`,
        [business.id, input.approverName, request.user.id],
      )
      const set = rows[0]
      for (const [i, item] of input.items.entries()) {
        await tx.query('insert into faqs (faq_set_id, position, question, answer) values ($1, $2, $3, $4)', [set.id, i + 1, item.question, item.answer])
      }
      await log(tx, request, {
        tenantId: business.tenant_id, businessId: business.id, action: 'faq.published',
        entityType: 'faq_set', entityId: set.id, details: { version: set.version, items: input.items.length },
      })
      return (await faqsOf(tx, business.id)).live
    })
    return live ? reply.code(201).send(live) : sendError(reply, 404)
  })

  // ---------- channels ----------

  app.patch('/api/admin/channels/:id', { config: adminOnly }, async (request, reply) => {
    const input = parse(channelUpdateSchema, request.body, reply)
    if (!input) return reply
    const channel = await db.transaction(async (tx) => {
      if (!UUID.test(request.params.id)) return null
      const { rows } = await tx.query(
        `select c.id, c.kind, c.state, c.monthly_limit, b.id as business_id, b.tenant_id
           from channels c join businesses b on b.id = c.business_id where c.id = $1 for update of c`,
        [request.params.id],
      )
      const current = rows[0]
      if (!current) return null
      const next = { state: input.state ?? current.state, monthlyLimit: input.monthlyLimit !== undefined ? input.monthlyLimit : current.monthly_limit }
      await tx.query('update channels set state = $2, monthly_limit = $3, updated_at = now() where id = $1', [current.id, next.state, next.monthlyLimit])
      // Only this channel changes: the business's other channels and its leads are left alone.
      await log(tx, request, {
        tenantId: current.tenant_id, businessId: current.business_id, action: 'channel.state_changed',
        entityType: 'channel', entityId: current.id, level: next.state === 'off' ? 'warning' : 'info',
        details: { kind: current.kind, from: current.state, to: next.state, monthlyLimit: next.monthlyLimit },
      })
      const { rows: view } = await tx.query(`select ${CHANNEL_COLUMNS} from channels c where c.id = $1`, [current.id])
      return view[0]
    })
    return channel ?? sendError(reply, 404)
  })

  // A WhatsApp number for a business (plan Section 12, step 8). It starts on, not yet linked: the
  // owner links it by QR (step 9) or the gateway does in the test build. One per business, and a
  // number belongs to one business only. A voice receptionist number is refused: it is not WhatsApp.
  app.post('/api/admin/businesses/:id/whatsapp', { config: adminOnly }, async (request, reply) => {
    const input = parse(whatsappChannelCreateSchema, request.body, reply)
    if (!input) return reply
    const conflict = (field, message) => ({ conflict: { message, fieldErrors: { [field]: [message] } } })
    const result = await db.transaction(async (tx) => {
      const business = await findBusiness(tx, request.params.id, { lock: true })
      if (!business) return null
      const { rows: own } = await tx.query(`select 1 from channels where business_id = $1 and kind = 'whatsapp'`, [business.id])
      if (own.length) return conflict('phoneNumber', 'This business already has a WhatsApp number.')
      const { rows: taken } = await tx.query(`select kind, phone_number from channels where phone_number is not null`)
      const clash = taken.find((c) => whatsappDigits(c.phone_number) === input.phoneNumber)
      if (clash?.kind === 'voice') return conflict('phoneNumber', 'That is a voice receptionist number. Use the business’s own WhatsApp number.')
      if (clash) return conflict('phoneNumber', 'Another business already uses this WhatsApp number.')
      const { rows } = await tx.query(
        `insert into channels (business_id, kind, state, phone_number, monthly_limit) values ($1, 'whatsapp', 'on', $2, $3) returning id`,
        [business.id, input.phoneNumber, input.monthlyLimit],
      )
      await log(tx, request, {
        tenantId: business.tenant_id, businessId: business.id, action: 'channel.whatsapp_added', entityType: 'channel', entityId: rows[0].id,
        details: { numberEnding: input.phoneNumber.slice(-4), monthlyLimit: input.monthlyLimit },
      })
      const { rows: view } = await tx.query(`select ${CHANNEL_COLUMNS} from channels c where c.id = $1`, [rows[0].id])
      return { channel: view[0] }
    })
    if (!result) return sendError(reply, 404)
    if (result.conflict) return sendError(reply, 409, result.conflict)
    return reply.code(201).send(result.channel)
  })

  // Every WhatsApp number: link, this cycle's conversations, and customers waiting for the team.
  app.get('/api/admin/whatsapp', { config: adminOnly }, async () => {
    const { rows } = await db.query(
      `select c.id, c.state, c.phone_number as "phoneNumber", c.link_status as "linkStatus", c.link_seen_at as "linkSeenAt",
              b.id as "businessId", b.name as "businessName", t.id as "tenantId", t.name as "tenantName", t.status as "tenantStatus",
              (select max(last_message_at) from wa_conversations w where w.channel_id = c.id) as "lastMessageAt",
              (select count(*)::int from leads l where l.business_id = b.id and l.channel = 'whatsapp' and l.status = 'new') as "newLeads",
              (select count(*)::int from leads l where l.business_id = b.id and l.channel = 'whatsapp'
                 and l.created_at > now() - interval '30 days') as "leads30Days"
         from channels c join businesses b on b.id = c.business_id join tenants t on t.id = b.tenant_id
        where c.kind = 'whatsapp'
        order by t.name, b.name`,
    )
    const usage = rows.length ? await usageRows(db, { businessIds: rows.map((r) => r.businessId), now: new Date(now()) }) : []
    return {
      items: rows.map((r) => {
        const u = usage.find((x) => x.businessId === r.businessId)
        return { ...r, conversationsUsed: u?.waConversationsUsed ?? 0, conversationsLimit: u?.waConversationsLimit ?? null, cycleEnd: u?.cycleEnd ?? null }
      }),
    }
  })

  // ---------- activity log ----------

  app.get('/api/admin/activity', { config: adminOnly }, async (request, reply) => {
    const query = parse(activityQuerySchema, request.query, reply, 400)
    if (!query) return reply
    const conditions = []
    const params = []
    if (query.level) conditions.push(`a.level = $${params.push(query.level)}`)
    if (query.tenantId) conditions.push(`a.tenant_id = $${params.push(query.tenantId)}`)
    const where = conditions.length ? `where ${conditions.join(' and ')}` : ''
    const total = (await db.query(`select count(*)::int as n from activity_log a ${where}`, params)).rows[0].n
    const { rows } = await db.query(
      `select a.id, a.action, a.level, a.actor_id, u.name as actor_name, a.tenant_id, a.business_id,
              a.entity_type, a.entity_id, a.details, a.created_at
         from activity_log a left join users u on u.id = a.actor_id
         ${where} order by a.created_at desc, a.id desc
        limit ${PAGE_SIZE} offset ${(query.page - 1) * PAGE_SIZE}`,
      params,
    )
    return {
      items: rows.map((r) => ({
        id: Number(r.id),
        action: r.action,
        level: r.level,
        actor: r.actor_id ? { id: r.actor_id, name: r.actor_name } : null,
        tenantId: r.tenant_id,
        businessId: r.business_id,
        entityType: r.entity_type,
        entityId: r.entity_id,
        details: r.details,
        createdAt: new Date(r.created_at).toISOString(),
      })),
      total,
      page: query.page,
      pageSize: PAGE_SIZE,
    }
  })
}
