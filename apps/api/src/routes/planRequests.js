import {
  CHANNEL_KINDS,
  MAX_FAQS,
  PLANS,
  activationRequestSchema,
  changeRequestListQuerySchema,
  fieldErrors,
  isSpamTrapFilled,
  planByCode,
  planRequestDecisionSchema,
  planRequestSchema,
  todayIn,
} from '@pulse/shared'
import { sendInvite } from '../auth/invite.js'
import { sendError } from '../errors.js'

// Plan request flow (docs/dashboards-plan.md, step 6):
//   1. A visitor sends a plan request from /signup. No account is made.
//   2. An admin approves it: the account (status "onboarding"), the business on the newest version of
//      the plan, its channels (switched off) and the owner are created; the invite email is simulated.
//   3. The owner signs in, sets up each business and submits it for activation (a change request).
//   4. An admin approves the activation (adminPanel.js): FAQs go live, the plan's channels switch on
//      and the account is active from that day.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const LIVE_PLAN_CODES = PLANS.filter((p) => !p.comingSoon).map((p) => p.code)
const DUPLICATE_WINDOW_HOURS = 24

export default async function planRequestRoutes(app, { rateLimit, now = () => Date.now(), log: logLine = () => {} }) {
  const { db } = app

  const parse = (schema, value, reply, status = 422) => {
    const parsed = schema.safeParse(value ?? {})
    if (!parsed.success) {
      sendError(reply, status, { fieldErrors: fieldErrors(parsed.error) })
      return null
    }
    return parsed.data
  }
  const invalid = (reply, field, message) => sendError(reply, 422, { fieldErrors: { [field]: [message] } })
  const activity = (q, { tenantId = null, businessId = null, actorId = null, action, entityType, entityId, level = 'info', details = {} }) =>
    q.query(
      `insert into activity_log (tenant_id, business_id, actor_id, action, entity_type, entity_id, level, details)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [tenantId, businessId, actorId, action, entityType, entityId, level, JSON.stringify(details)],
    )

  // ---------- 1. the visitor's request ----------

  app.post('/api/plan-requests', { bodyLimit: 16 * 1024, config: { rateLimit, access: 'visitor' } }, async (request, reply) => {
    if (isSpamTrapFilled(request.body)) return reply.code(201).send({ reference: 'PR-000000' })
    const input = parse(planRequestSchema, request.body, reply)
    if (!input) return reply

    const result = await db.transaction(async (tx) => {
      const byKey = await tx.query('select ref from plan_requests where idempotency_key = $1', [input.idempotencyKey])
      if (byKey.rows[0]) return { status: 200, ref: byKey.rows[0].ref }
      // The same person asking for the same plan again within a day gets the first request back.
      const duplicate = await tx.query(
        `select ref from plan_requests
          where contact_email = $1 and plan_code = $2 and status = 'pending' and created_at >= now() - make_interval(hours => $3)
          order by created_at limit 1`,
        [input.email, input.planCode, DUPLICATE_WINDOW_HOURS],
      )
      if (duplicate.rows[0]) return { status: 200, ref: duplicate.rows[0].ref }

      const { rows } = await tx.query(
        `insert into plan_requests (plan_code, contact_name, contact_email, contact_phone, business_name, time_zone, note, idempotency_key)
         values ($1, $2, $3, $4, $5, $6, $7, $8)
         on conflict (idempotency_key) do nothing
         returning id, ref`,
        [input.planCode, input.name, input.email, input.phone ?? null, input.businessName, input.timeZone, input.note ?? null, input.idempotencyKey],
      )
      if (!rows[0]) {
        const raced = await tx.query('select ref from plan_requests where idempotency_key = $1', [input.idempotencyKey])
        return { status: 200, ref: raced.rows[0].ref }
      }
      // No contact details in the log: the plan and the reference are enough to follow it.
      await activity(tx, { action: 'plan_request.created', entityType: 'plan_request', entityId: rows[0].id, details: { planCode: input.planCode, ref: rows[0].ref } })
      return { status: 201, ref: rows[0].ref }
    })
    return reply.code(result.status).send({ reference: result.ref })
  })

  // ---------- 2. the admin's decision ----------

  const REQUEST_COLUMNS = `r.id, r.ref, r.plan_code as "planCode", r.contact_name as "name", r.contact_email as "email",
    r.contact_phone as "phone", r.business_name as "businessName", r.time_zone as "timeZone", r.note, r.status,
    r.created_at as "createdAt", r.tenant_id as "tenantId", d.name as "decidedBy", r.decided_at as "decidedAt",
    r.decision_note as "decisionNote"`
  const requestView = (r) => ({ ...r, createdAt: new Date(r.createdAt).toISOString(), decidedAt: r.decidedAt ? new Date(r.decidedAt).toISOString() : null })

  app.get('/api/admin/plan-requests', { config: { access: ['admin'] } }, async (request, reply) => {
    const query = parse(changeRequestListQuerySchema, request.query, reply, 400)
    if (!query) return reply
    const where = { pending: `where r.status = 'pending'`, decided: `where r.status <> 'pending'`, all: '' }[query.status]
    const { rows } = await db.query(
      `select ${REQUEST_COLUMNS} from plan_requests r left join users d on d.id = r.decided_by ${where}
        order by (r.status = 'pending') desc, r.created_at ${query.status === 'pending' ? 'asc' : 'desc'} limit 200`,
    )
    return { items: rows.map(requestView) }
  })

  app.post('/api/admin/plan-requests/:id/decision', { config: { access: ['admin'] } }, async (request, reply) => {
    const input = parse(planRequestDecisionSchema, request.body, reply)
    if (!input) return reply
    const id = request.params.id
    if (!UUID.test(id)) return sendError(reply, 404)

    const result = await db.transaction(async (tx) => {
      const { rows } = await tx.query('select * from plan_requests where id = $1 for update', [id])
      const r = rows[0]
      if (!r) return { status: 404 }
      if (r.status !== 'pending') return { status: 409 }
      const actorId = request.user.id

      if (input.decision === 'reject') {
        await tx.query(`update plan_requests set status = 'rejected', decided_by = $2, decided_at = now(), decision_note = $3 where id = $1`, [id, actorId, input.note || null])
        await activity(tx, { actorId, action: 'plan_request.rejected', entityType: 'plan_request', entityId: id, details: { planCode: r.plan_code, ref: r.ref } })
        return { status: 200 }
      }

      const taken = await tx.query('select 1 from users where email = $1', [input.ownerEmail])
      if (taken.rows.length) return { status: 422, field: 'ownerEmail', message: 'Someone already uses this email. Use a different one.' }
      const { rows: plans } = await tx.query(
        `select code, version, monthly_cents, setup_cents from plans where code = $1 order by created_at desc, version desc limit 1`,
        [input.planCode],
      )
      const plan = plans[0]
      if (!plan || !LIVE_PLAN_CODES.includes(plan.code)) return { status: 422, field: 'planCode', message: 'Choose one of the plans available now.' }
      const today = todayIn(input.timeZone, new Date(now()))

      // The account starts "onboarding": its owner can sign in and set up, nothing is live yet.
      // Rate and setup fee come from the plan version; the allowances are the plan's (none agreed here).
      const { rows: [tenant] } = await tx.query(
        `insert into tenants (name, status, plan_code, plan_version, setup_fee_cents, monthly_rate_cents, allowances, activation_date, billing_day)
         values ($1, 'onboarding', $2, $3, $4, $5, '{}', $6, $7) returning id`,
        [input.businessName, plan.code, plan.version, plan.setup_cents, plan.monthly_cents, today, input.billingDay],
      )
      const { rows: [business] } = await tx.query('insert into businesses (tenant_id, name, time_zone) values ($1, $2, $3) returning id', [
        tenant.id, input.businessName, input.timeZone,
      ])
      await tx.query(
        `insert into subscriptions (business_id, tenant_id, plan_code, plan_version, activation_date, billing_day) values ($1, $2, $3, $4, $5, $6)`,
        [business.id, tenant.id, plan.code, plan.version, today, input.billingDay],
      )
      // The plan's channels are linked now and switched on when the account is activated.
      for (const kind of (planByCode(plan.code)?.agents ?? []).filter((a) => CHANNEL_KINDS.includes(a))) {
        await tx.query(`insert into channels (business_id, kind, state) values ($1, $2, 'off')`, [business.id, kind])
      }
      const { rows: [owner] } = await tx.query(`insert into users (email, name, role, tenant_id) values ($1, $2, 'owner', $3) returning id`, [
        input.ownerEmail, input.ownerName, tenant.id,
      ])
      await tx.query(
        `update plan_requests set status = 'approved', decided_by = $2, decided_at = now(), decision_note = $3, tenant_id = $4 where id = $1`,
        [id, actorId, input.note || null, tenant.id],
      )
      await activity(tx, { tenantId: tenant.id, actorId, action: 'plan_request.approved', entityType: 'plan_request', entityId: id, details: { planCode: plan.code, ref: r.ref } })
      await activity(tx, { tenantId: tenant.id, actorId, action: 'tenant.created', entityType: 'tenant', entityId: tenant.id, details: { planCode: plan.code, planVersion: plan.version } })
      await activity(tx, { tenantId: tenant.id, actorId, action: 'user.created', entityType: 'user', entityId: owner.id, details: { role: 'owner' } })
      return { status: 200, tenantId: tenant.id, ownerId: owner.id }
    })

    if (result.status === 404) return sendError(reply, 404)
    if (result.status === 409) return sendError(reply, 409, { message: 'Someone already decided this request. Refresh to see the latest.' })
    if (result.status === 422) return invalid(reply, result.field, result.message)
    // The owner's invitation: a one-time link to set their password (auth/accountEmails.js).
    if (result.ownerId) await sendInvite(app, result.ownerId, logLine, 'owner')
    const { rows } = await db.query(`select ${REQUEST_COLUMNS} from plan_requests r left join users d on d.id = r.decided_by where r.id = $1`, [id])
    return requestView(rows[0])
  })

  // ---------- 3. the owner's setup ----------

  /** The owner's account while it is onboarding, or null (then the setup screens answer 404). */
  async function onboardingTenant(request) {
    const { rows } = await db.query(`select id, name from tenants where id = $1 and status = 'onboarding'`, [request.user.tenantId])
    return rows[0] ?? null
  }

  app.get('/api/app/setup', { config: { access: ['owner'] } }, async (request, reply) => {
    const tenant = await onboardingTenant(request)
    if (!tenant) return sendError(reply, 404)
    const { rows: businesses } = await db.query(
      `select b.id, b.name, b.time_zone as "timeZone", b.hours, b.callback_inbox as "callbackInbox",
              b.fallback_destination as "fallbackDestination", s.plan_code as "planCode"
         from businesses b join subscriptions s on s.business_id = b.id where b.tenant_id = $1 order by b.name`,
      [tenant.id],
    )
    const { rows: pending } = await db.query(
      `select id, created_at as "createdAt" from change_requests where tenant_id = $1 and kind = 'activation' and status = 'pending'`,
      [tenant.id],
    )
    return {
      accountName: tenant.name,
      submittedAt: pending[0] ? new Date(pending[0].createdAt).toISOString() : null,
      businesses: businesses.map((b) => ({
        ...b,
        planName: planByCode(b.planCode)?.name ?? b.planCode,
        faqLimit: planByCode(b.planCode)?.allowances?.faqs ?? MAX_FAQS,
      })),
    }
  })

  app.post('/api/app/activation', { config: { access: ['owner'] } }, async (request, reply) => {
    const input = parse(activationRequestSchema, request.body, reply)
    if (!input) return reply
    const tenant = await onboardingTenant(request)
    if (!tenant) return sendError(reply, 404)

    const result = await db.transaction(async (tx) => {
      const { rows: businesses } = await tx.query(
        'select b.id, s.plan_code from businesses b join subscriptions s on s.business_id = b.id where b.tenant_id = $1',
        [tenant.id],
      )
      const sent = input.businesses.map((b) => b.businessId)
      if (sent.some((id) => !businesses.some((b) => b.id === id))) return { status: 404 }
      if (businesses.some((b) => !sent.includes(b.id))) return { status: 422, field: 'businesses', message: 'Set up every business before you submit.' }
      for (const b of input.businesses) {
        const limit = planByCode(businesses.find((x) => x.id === b.businessId).plan_code)?.allowances?.faqs ?? MAX_FAQS
        if (b.faqs.length > limit) return { status: 422, field: 'faqs', message: `Your plan includes up to ${limit} FAQs.` }
      }
      const waiting = await tx.query(`select 1 from change_requests where tenant_id = $1 and kind = 'activation' and status = 'pending' for update`, [tenant.id])
      if (waiting.rows.length) return { status: 409 }

      // Hours, time zone and routing are saved now (nothing is live yet); the FAQs wait in the request
      // until an admin approves them, as every FAQ change does.
      for (const b of input.businesses) {
        await tx.query(
          `update businesses set time_zone = $2, hours = $3, callback_inbox = $4, fallback_destination = $5, updated_at = now() where id = $1`,
          [b.businessId, b.timeZone, JSON.stringify(b.hours), b.callbackInbox, b.fallbackDestination],
        )
      }
      const details = { businesses: input.businesses.map((b) => ({ businessId: b.businessId, faqs: b.faqs })) }
      const { rows } = await tx.query(
        `insert into change_requests (tenant_id, kind, details, requested_by) values ($1, 'activation', $2, $3) returning id, created_at as "createdAt"`,
        [tenant.id, JSON.stringify(details), request.user.id],
      )
      await activity(tx, {
        tenantId: tenant.id, actorId: request.user.id, action: 'change_request.created', entityType: 'change_request', entityId: rows[0].id,
        details: { kind: 'activation' },
      })
      return { status: 201, request: { id: rows[0].id, kind: 'activation', status: 'pending', createdAt: new Date(rows[0].createdAt).toISOString() } }
    })

    if (result.status === 404) return sendError(reply, 404)
    if (result.status === 409) return sendError(reply, 409, { message: 'Your setup is already with Deskavo. You will hear back soon.' })
    if (result.status === 422) return invalid(reply, result.field, result.message)
    return reply.code(201).send(result.request)
  })
}
