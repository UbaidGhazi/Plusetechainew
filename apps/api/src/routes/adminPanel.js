import {
  AGENT_LABELS,
  APP_SCREENS,
  APP_SCREEN_LABELS,
  CHANNEL_KINDS,
  CLOSABLE_SCREENS,
  PLANS,
  adminUserCreateSchema,
  adminUserListQuerySchema,
  adminUserPatchSchema,
  billingStatusSchema,
  changeRequestDecisionSchema,
  changeRequestListQuerySchema,
  fieldErrors,
  planByCode,
  planScreens,
  planVersionCreateSchema,
  subscriptionUpdateSchema,
  todayIn,
} from '@pulse/shared'
import { sendInvite } from '../auth/invite.js'
import { sendError } from '../errors.js'
import { nearLimit, usageRows } from '../usage.js'
import { leadStats } from '../leadStats.js'
import { revenueSummary } from '../revenue.js'

const REVENUE_TIME_ZONE = 'America/Toronto' // Pulse Tech AI's own day, for "this month" and the chart

// Admin panel screens added in step 4 (docs/dashboards-plan.md): Overview, Dashboard access,
// Approvals, Plans and pricing, Billing status and Users. Pulse admins only; every change is
// written to the activity log. Tenants, channels, FAQs and the activity log are in admin.js.

const adminOnly = { access: ['admin'] }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const LIVE_PLAN_CODES = PLANS.filter((p) => !p.comingSoon).map((p) => p.code)
/** Role changes an admin may make: within Pulse's team, or within one subscriber account. */
const ROLE_GROUPS = [['admin', 'lead_staff'], ['owner', 'business_staff']]
const sameGroup = (a, b) => ROLE_GROUPS.some((g) => g.includes(a) && g.includes(b))

export default async function adminPanelRoutes(app, { provider, now = () => Date.now(), log: logLine = () => {} }) {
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

  const log = (q, request, { tenantId = null, businessId = null, action, entityType, entityId, level = 'info', details = {} }) =>
    q.query(
      `insert into activity_log (tenant_id, business_id, actor_id, action, entity_type, entity_id, level, details)
       values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [tenantId, businessId, request.user.id, action, entityType, entityId, level, JSON.stringify(details)],
    )

  /** The newest version of a plan (the one new subscriptions and plan changes use). */
  async function latestPlan(q, code) {
    const { rows } = await q.query(
      `select code, version, name from plans where code = $1 order by created_at desc, version desc limit 1`,
      [code],
    )
    return rows[0] ?? null
  }

  /** Channels the plan's agents need: created switched off, so an admin turns each on on purpose. */
  async function addPlanChannels(q, businessId, planCode) {
    const kinds = (planByCode(planCode)?.agents ?? []).filter((a) => CHANNEL_KINDS.includes(a))
    for (const kind of kinds) {
      await q.query(
        `insert into channels (business_id, kind, state) values ($1, $2, $3) on conflict (business_id, kind) do nothing`,
        [businessId, kind, kind === 'form' ? 'on' : 'off'],
      )
    }
  }

  /**
   * Moves one business to the newest version of a live plan. Screens an admin closed stay closed
   * only where the new plan still opens them. Returns an error message, or null when done.
   */
  async function changePlan(tx, request, businessId, planCode) {
    if (!LIVE_PLAN_CODES.includes(planCode)) return 'Choose one of the plans available now.'
    const plan = await latestPlan(tx, planCode)
    if (!plan) return 'That plan has no published version.'
    const { rows } = await tx.query(
      'select tenant_id, plan_code, plan_version, closed_screens from subscriptions where business_id = $1 for update',
      [businessId],
    )
    const sub = rows[0]
    if (sub.plan_code === plan.code && sub.plan_version === plan.version) return 'This business is already on that plan.'
    const opens = planScreens(plan.code)
    await tx.query(
      `update subscriptions set plan_code = $2, plan_version = $3, closed_screens = $4, updated_at = now() where business_id = $1`,
      [businessId, plan.code, plan.version, sub.closed_screens.filter((s) => opens.includes(s))],
    )
    await addPlanChannels(tx, businessId, plan.code)
    await log(tx, request, {
      tenantId: sub.tenant_id, businessId, action: 'subscription.plan_changed', entityType: 'business', entityId: businessId,
      details: { from: sub.plan_code, fromVersion: sub.plan_version, to: plan.code, toVersion: plan.version },
    })
    return null
  }

  // ---------- Overview ----------

  app.get('/api/admin/overview', { config: adminOnly }, () => db.together(async (q) => {
    const today = todayIn(REVENUE_TIME_ZONE, new Date(now()))
    const [{ rows: [accounts] }, { rows: businesses }, usage, { rows: [failed] }, { rows: recentWarnings }, { rows: [pending] }, revenue, stats] = await Promise.all([q.query(
      `select count(*) filter (where status = 'active')::int as active,
              count(*) filter (where status = 'suspended')::int as suspended,
              count(*) filter (where status = 'cancelled')::int as cancelled,
              count(*) filter (where status = 'onboarding')::int as onboarding
         from tenants`,
    ),
    // Every account, Deskavo's own included: its plan and usage show like any business's.
    q.query(
      `select b.id, b.tenant_id as "tenantId", t.name as "tenantName", t.status
         from businesses b join tenants t on t.id = b.tenant_id`,
    ),
    usageRows(q, { now: new Date(now()) }),
    q.query(`select count(*)::int as n from notifications where status = 'failed'`),
    q.query(
      `select a.id, a.action, a.level, a.tenant_id as "tenantId", a.business_id as "businessId", a.details, a.created_at as "createdAt"
         from activity_log a where a.level <> 'info' order by a.created_at desc, a.id desc limit 5`,
    ),
    q.query(
      `select (select count(*) from change_requests where status = 'pending') + (select count(*) from plan_requests where status = 'pending') as n`,
    ),
    revenueSummary(q, { today }),
    leadStats(q, { today, timeZone: REVENUE_TIME_ZONE })])
    return {
      accounts,
      activeBusinesses: businesses.filter((b) => b.status === 'active').length,
      usageWarnings: usage.filter(nearLimit).map((r) => {
        const b = businesses.find((x) => x.id === r.businessId)
        return { ...r, tenantId: b.tenantId, tenantName: b.tenantName }
      }),
      revenue,
      ...stats,
      failedDeliveries: failed.n,
      recentWarnings: recentWarnings.map((w) => ({ ...w, id: Number(w.id), createdAt: new Date(w.createdAt).toISOString() })),
      pendingApprovals: Number(pending.n),
    }
  }))

  // ---------- Dashboard access ----------

  async function accessView(q, tenantId) {
    const { rows: tenant } = await q.query('select id, name, internal from tenants where id = $1', [tenantId])
    if (!tenant[0] || tenant[0].internal) return null
    const { rows: subs } = await q.query(
      `select b.id as "businessId", b.name, s.plan_code as "planCode", s.plan_version as "planVersion",
              s.activation_date::text as "activationDate", s.closed_screens as "closedScreens", p.name as "planName"
         from businesses b join subscriptions s on s.business_id = b.id
         left join plans p on p.code = s.plan_code and p.version = s.plan_version
        where b.tenant_id = $1 order by b.name`,
      [tenantId],
    )
    const { rows: channels } = await q.query(
      `select c.business_id, c.kind, c.state from channels c join businesses b on b.id = c.business_id where b.tenant_id = $1`,
      [tenantId],
    )
    const { rows: owners } = await q.query(
      `select id, name, email, status, mfa_enabled as "mfaEnabled" from users
        where tenant_id = $1 and role = 'owner' and status <> 'removed' order by name`,
      [tenantId],
    )
    const plans = []
    for (const code of LIVE_PLAN_CODES) {
      const p = await latestPlan(q, code)
      if (p) plans.push({ code: p.code, version: p.version, name: p.name })
    }
    return {
      tenantId,
      businesses: subs.map((s) => {
        const opens = planScreens(s.planCode)
        return {
          ...s,
          screens: APP_SCREENS.map((key) => ({
            key,
            label: APP_SCREEN_LABELS[key],
            inPlan: opens.includes(key),
            closable: CLOSABLE_SCREENS.includes(key) && opens.includes(key),
            open: opens.includes(key) && !s.closedScreens.includes(key),
          })),
          agents: (planByCode(s.planCode)?.agents ?? []).map((key) => ({
            key,
            label: AGENT_LABELS[key],
            state: key === 'saved_replies' ? 'manual' : (channels.find((c) => c.business_id === s.businessId && c.kind === key)?.state ?? 'off'),
          })),
        }
      }),
      owners,
      plans,
    }
  }

  app.get('/api/admin/tenants/:id/access', { config: adminOnly }, async (request, reply) => {
    if (!UUID.test(request.params.id)) return sendError(reply, 404)
    return (await accessView(db, request.params.id)) ?? sendError(reply, 404)
  })

  app.patch('/api/admin/businesses/:id/subscription', { config: adminOnly }, async (request, reply) => {
    const input = parse(subscriptionUpdateSchema, request.body, reply)
    if (!input) return reply
    if (!UUID.test(request.params.id)) return sendError(reply, 404)
    const businessId = request.params.id
    const result = await db.transaction(async (tx) => {
      const { rows } = await tx.query('select tenant_id, plan_code, closed_screens from subscriptions where business_id = $1 for update', [businessId])
      if (!rows[0]) return { status: 404 }
      if (input.planCode !== undefined && input.planCode !== rows[0].plan_code) {
        const problem = await changePlan(tx, request, businessId, input.planCode)
        if (problem) return { status: 422, field: 'planCode', message: problem }
      }
      if (input.closedScreens !== undefined) {
        const { rows: cur } = await tx.query('select plan_code, closed_screens from subscriptions where business_id = $1', [businessId])
        const opens = planScreens(cur[0].plan_code)
        const closed = [...new Set(input.closedScreens)]
        if (closed.some((s) => !CLOSABLE_SCREENS.includes(s) || !opens.includes(s))) {
          return { status: 422, field: 'closedScreens', message: 'Only Calls, Chat widget, Agents and Usage can be closed, and only when the plan opens them.' }
        }
        const before = cur[0].closed_screens
        if (closed.length !== before.length || closed.some((s) => !before.includes(s))) {
          await tx.query('update subscriptions set closed_screens = $2, updated_at = now() where business_id = $1', [businessId, closed])
          await log(tx, request, {
            tenantId: rows[0].tenant_id, businessId, action: 'subscription.screens_changed', entityType: 'business', entityId: businessId,
            details: { closed: closed.filter((s) => !before.includes(s)), opened: before.filter((s) => !closed.includes(s)) },
          })
        }
      }
      return { status: 200, view: await accessView(tx, rows[0].tenant_id) }
    })
    if (result.status === 404) return sendError(reply, 404)
    if (result.status === 422) return invalid(reply, result.field, result.message)
    return result.view
  })

  // ---------- Billing status ----------

  app.patch('/api/admin/tenants/:id/billing', { config: adminOnly }, async (request, reply) => {
    const input = parse(billingStatusSchema, request.body, reply)
    if (!input) return reply
    if (!UUID.test(request.params.id)) return sendError(reply, 404)
    const out = await db.transaction(async (tx) => {
      const { rows } = await tx.query(
        `update tenants set setup_fee_received = coalesce($2, setup_fee_received), invoice_status = coalesce($3, invoice_status)
          where id = $1 and not internal
          returning setup_fee_received as "setupFeeReceived", invoice_status as "invoiceStatus"`,
        [request.params.id, input.setupFeeReceived ?? null, input.invoiceStatus ?? null],
      )
      if (!rows[0]) return null
      await log(tx, request, {
        tenantId: request.params.id, action: 'billing.updated', entityType: 'tenant', entityId: request.params.id,
        level: input.invoiceStatus === 'overdue' ? 'warning' : 'info', details: input,
      })
      return rows[0]
    })
    return out ?? sendError(reply, 404)
  })

  // ---------- Approvals (change requests from subscribers) ----------

  const REQUEST_COLUMNS = `r.id, r.kind, r.status, r.details, r.created_at as "createdAt", r.tenant_id as "tenantId",
    t.name as "tenantName", r.business_id as "businessId", b.name as "businessName", u.name as "requestedBy",
    d.name as "decidedBy", r.decided_at as "decidedAt", r.decision_note as "decisionNote"`
  const REQUEST_FROM = `change_requests r join tenants t on t.id = r.tenant_id
    left join businesses b on b.id = r.business_id left join users u on u.id = r.requested_by
    left join users d on d.id = r.decided_by`
  const requestView = (r) => ({ ...r, createdAt: new Date(r.createdAt).toISOString(), decidedAt: r.decidedAt ? new Date(r.decidedAt).toISOString() : null })

  app.get('/api/admin/change-requests', { config: adminOnly }, async (request, reply) => {
    const query = parse(changeRequestListQuerySchema, request.query, reply, 400)
    if (!query) return reply
    const where = { pending: `where r.status = 'pending'`, decided: `where r.status <> 'pending'`, all: '' }[query.status]
    const { rows } = await db.query(
      `select ${REQUEST_COLUMNS} from ${REQUEST_FROM} ${where}
        order by (r.status = 'pending') desc, r.created_at ${query.status === 'pending' ? 'asc' : 'desc'} limit 200`,
    )
    return { items: rows.map(requestView) }
  })

  /** A new live FAQ version for one business, with the deciding admin as approver. */
  async function publishFaqs(tx, request, { tenantId, businessId, items, requestId }) {
    const { rows } = await tx.query(
      `insert into faq_sets (business_id, version, approver_name, created_by)
       values ($1, (select coalesce(max(version), 0) + 1 from faq_sets where business_id = $1), $2, $3) returning id, version`,
      [businessId, request.user.name, request.user.id],
    )
    for (const [i, item] of items.entries()) {
      await tx.query('insert into faqs (faq_set_id, position, question, answer) values ($1, $2, $3, $4)', [rows[0].id, i + 1, item.question, item.answer])
    }
    await log(tx, request, { tenantId, businessId, action: 'faq.published', entityType: 'faq_set', entityId: rows[0].id, details: { version: rows[0].version, items: items.length, requestId } })
  }

  /**
   * Activation (step 6): the owner's setup is approved. Each business gets its FAQs, the plan's
   * channels switch on and the subscription starts today in the business's time zone; the account
   * becomes active.
   */
  async function activate(tx, request, r) {
    const { rows: tenant } = await tx.query('select status from tenants where id = $1 for update', [r.tenant_id])
    if (tenant[0].status !== 'onboarding') return 'This account is no longer setting up. Reject the request.'
    let firstDay = null
    for (const b of r.details.businesses) {
      await publishFaqs(tx, request, { tenantId: r.tenant_id, businessId: b.businessId, items: b.faqs, requestId: r.id })
      const { rows: [biz] } = await tx.query('select time_zone from businesses where id = $1', [b.businessId])
      const day = todayIn(biz.time_zone, new Date(now()))
      firstDay ??= day
      await tx.query('update subscriptions set activation_date = $2, updated_at = now() where business_id = $1', [b.businessId, day])
      const { rows: on } = await tx.query(`update channels set state = 'on', updated_at = now() where business_id = $1 and state = 'off' returning kind`, [b.businessId])
      for (const c of on) {
        await log(tx, request, { tenantId: r.tenant_id, businessId: b.businessId, action: 'channel.state_changed', entityType: 'channel', entityId: null, details: { kind: c.kind, from: 'off', to: 'on' } })
      }
    }
    await tx.query(`update tenants set status = 'active', activation_date = $2 where id = $1`, [r.tenant_id, firstDay])
    await log(tx, request, { tenantId: r.tenant_id, action: 'tenant.activated', entityType: 'tenant', entityId: r.tenant_id, details: { from: 'onboarding', to: 'active', requestId: r.id } })
    return null
  }

  /** Applies an approved request. Returns an error message, or null when done. */
  async function applyRequest(tx, request, r) {
    if (r.kind === 'activation') return activate(tx, request, r)
    const base = { tenantId: r.tenant_id, businessId: r.business_id, entityType: 'business', entityId: r.business_id }
    if (r.kind === 'routing') {
      await tx.query('update businesses set callback_inbox = $2, fallback_destination = $3, updated_at = now() where id = $1', [
        r.business_id, r.details.callbackInbox, r.details.fallbackDestination,
      ])
      await log(tx, request, { ...base, action: 'routing.changed', details: { fields: ['callbackInbox', 'fallbackDestination'], requestId: r.id } })
      return null
    }
    if (r.kind === 'faqs') {
      await publishFaqs(tx, request, { tenantId: r.tenant_id, businessId: r.business_id, items: r.details.items, requestId: r.id })
      return null
    }
    if (r.kind === 'plan_change') return changePlan(tx, request, r.business_id, r.details.planCode)
    if (r.kind === 'cancellation') {
      // The business stops: every channel off. Its leads, notes and history are kept.
      const { rows } = await tx.query(`update channels set state = 'off', updated_at = now() where business_id = $1 and state <> 'off' returning id`, [r.business_id])
      await log(tx, request, { ...base, action: 'business.cancelled', level: 'warning', details: { channelsChanged: rows.length, requestId: r.id } })
      return null
    }
    // new_business: Pulse creates it on the chosen plan, starting today, on the account's billing day.
    if (!LIVE_PLAN_CODES.includes(r.details.planCode)) return 'That plan is no longer available. Reject the request and agree another plan.'
    const plan = await latestPlan(tx, r.details.planCode)
    const { rows: tenant } = await tx.query('select billing_day from tenants where id = $1', [r.tenant_id])
    const { rows: created } = await tx.query('insert into businesses (tenant_id, name, time_zone) values ($1, $2, $3) returning id', [
      r.tenant_id, r.details.name, r.details.timeZone,
    ])
    const businessId = created[0].id
    await tx.query(
      `insert into subscriptions (business_id, tenant_id, plan_code, plan_version, activation_date, billing_day) values ($1, $2, $3, $4, $5, $6)`,
      [businessId, r.tenant_id, plan.code, plan.version, todayIn(r.details.timeZone, new Date(now())), tenant[0].billing_day],
    )
    await addPlanChannels(tx, businessId, plan.code)
    await tx.query('update change_requests set business_id = $2 where id = $1', [r.id, businessId])
    await log(tx, request, { tenantId: r.tenant_id, businessId, action: 'business.created', entityType: 'business', entityId: businessId, details: { planCode: plan.code, planVersion: plan.version, requestId: r.id } })
    return null
  }

  app.post('/api/admin/change-requests/:id/decision', { config: adminOnly }, async (request, reply) => {
    const input = parse(changeRequestDecisionSchema, request.body, reply)
    if (!input) return reply
    if (!UUID.test(request.params.id)) return sendError(reply, 404)
    const result = await db.transaction(async (tx) => {
      const { rows } = await tx.query('select * from change_requests where id = $1 for update', [request.params.id])
      const r = rows[0]
      if (!r) return { status: 404 }
      if (r.status !== 'pending') return { status: 409 }
      if (input.decision === 'approve') {
        const problem = await applyRequest(tx, request, r)
        if (problem) return { status: 422, message: problem }
      }
      const status = input.decision === 'approve' ? 'approved' : 'rejected'
      await tx.query(
        `update change_requests set status = $2, decided_by = $3, decided_at = now(), decision_note = $4 where id = $1`,
        [r.id, status, request.user.id, input.note || null],
      )
      await log(tx, request, {
        tenantId: r.tenant_id, businessId: r.business_id, action: `change_request.${status}`, entityType: 'change_request', entityId: r.id,
        details: { kind: r.kind },
      })
      const { rows: view } = await tx.query(`select ${REQUEST_COLUMNS} from ${REQUEST_FROM} where r.id = $1`, [r.id])
      return { status: 200, view: requestView(view[0]) }
    })
    if (result.status === 404) return sendError(reply, 404)
    if (result.status === 409) return sendError(reply, 409, { message: 'Someone already decided this request. Refresh to see the latest.' })
    if (result.status === 422) return invalid(reply, 'decision', result.message)
    return result.view
  })

  // ---------- Plans and pricing ----------

  async function plansView(q) {
    const { rows } = await q.query(
      `select p.code, p.version, p.name, p.monthly_cents as "monthlyCents", p.setup_cents as "setupCents",
              p.limits_text as "limitsText", p.allowances, p.created_at as "createdAt",
              (select count(*)::int from subscriptions s where s.plan_code = p.code and s.plan_version = p.version) as businesses
         from plans p order by p.created_at desc, p.version desc`,
    )
    return PLANS.map((p) => ({
      code: p.code,
      name: p.name,
      comingSoon: Boolean(p.comingSoon),
      agents: p.agents,
      versions: rows.filter((r) => r.code === p.code).map((r) => ({ ...r, createdAt: new Date(r.createdAt).toISOString() })),
    }))
  }

  app.get('/api/admin/plans', { config: adminOnly }, async () => ({ items: await plansView(db) }))

  app.post('/api/admin/plans/:code/versions', { config: adminOnly }, async (request, reply) => {
    const plan = planByCode(request.params.code)
    if (!plan) return sendError(reply, 404)
    const input = parse(planVersionCreateSchema, request.body, reply)
    if (!input) return reply
    const created = await db.transaction(async (tx) => {
      await tx.query('select pg_advisory_xact_lock(hashtext($1))', [`plan:${plan.code}`])
      const { rows } = await tx.query('select version from plans where code = $1', [plan.code])
      const month = todayIn('America/Toronto', new Date(now())).slice(0, 7)
      let n = rows.length + 1
      while (rows.some((r) => r.version === `${month}-v${n}`)) n += 1
      const version = `${month}-v${n}`
      await tx.query(
        `insert into plans (code, version, name, monthly_cents, setup_cents, limits_text, allowances) values ($1, $2, $3, $4, $5, $6, $7)`,
        [plan.code, version, plan.name, input.monthlyCents, input.setupCents, input.limitsText, JSON.stringify(input.allowances)],
      )
      await log(tx, request, {
        action: 'plan.version_created', entityType: 'plan', entityId: null,
        details: { code: plan.code, version, monthlyCents: input.monthlyCents, setupCents: input.setupCents },
      })
      return (await plansView(tx)).find((p) => p.code === plan.code)
    })
    return reply.code(201).send(created)
  })

  // ---------- Users ----------

  const USER_COLUMNS = `u.id, u.name, u.email, u.role, u.status, u.tenant_id as "tenantId", t.name as "tenantName",
    u.mfa_enabled as "mfaEnabled", u.last_sign_in_at as "lastSignInAt", u.password_hash is not null as "passwordSet"`
  const userView = (u) => ({ ...u, lastSignInAt: u.lastSignInAt ? new Date(u.lastSignInAt).toISOString() : null })
  const oneUser = async (q, id) =>
    (await q.query(`select ${USER_COLUMNS} from users u left join tenants t on t.id = u.tenant_id where u.id = $1`, [id])).rows[0] ?? null

  app.get('/api/admin/users', { config: adminOnly }, async (request, reply) => {
    const query = parse(adminUserListQuerySchema, request.query, reply, 400)
    if (!query) return reply
    const conditions = [`u.status <> 'removed'`]
    const params = []
    if (query.role) conditions.push(`u.role = $${params.push(query.role)}`)
    if (query.q) {
      params.push(`%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`)
      conditions.push(`(u.name ilike $${params.length} or u.email ilike $${params.length} or t.name ilike $${params.length})`)
    }
    const { rows } = await db.query(
      `select ${USER_COLUMNS} from users u left join tenants t on t.id = u.tenant_id
        where ${conditions.join(' and ')}
        order by array_position(array['admin','lead_staff','owner','business_staff'], u.role), t.name nulls first, u.name`,
      params,
    )
    return { items: rows.map(userView) }
  })

  /** Lead staff work Pulse's own leads: membership of Pulse's internal businesses. */
  const joinPulse = (q, userId) =>
    q.query(
      `insert into memberships (user_id, business_id)
       select $1, b.id from businesses b join tenants t on t.id = b.tenant_id where t.internal
       on conflict do nothing`,
      [userId],
    )

  app.post('/api/admin/users', { config: adminOnly }, async (request, reply) => {
    const input = parse(adminUserCreateSchema, request.body, reply)
    if (!input) return reply
    const tenantId = input.role === 'owner' ? input.tenantId : null
    if (tenantId) {
      const { rows } = await db.query('select internal, status from tenants where id = $1', [tenantId])
      if (!rows[0] || rows[0].internal) return invalid(reply, 'tenantId', 'Choose a subscriber account.')
      if (rows[0].status === 'cancelled') return invalid(reply, 'tenantId', 'This account is cancelled.')
    }
    const taken = await db.query('select 1 from users where email = $1', [input.email])
    if (taken.rows.length) return sendError(reply, 409, { fieldErrors: { email: ['Someone already uses this email. Use a different one.'] } })
    const user = await db.transaction(async (tx) => {
      const { rows } = await tx.query(
        `insert into users (email, name, role, tenant_id) values ($1, $2, $3, $4) returning id`,
        [input.email, input.name, input.role, tenantId],
      )
      if (input.role === 'lead_staff') await joinPulse(tx, rows[0].id)
      await log(tx, request, { tenantId, action: 'user.created', entityType: 'user', entityId: rows[0].id, details: { role: input.role } })
      return oneUser(tx, rows[0].id)
    })
    // Their invitation: a one-time link to set a password (auth/accountEmails.js).
    // invite: 'sent' | 'preview' (email not set up, saved as a local file) | 'not_sent'
    const invite = await sendInvite(app, user.id, logLine, user.role)
    return reply.code(201).send({ ...userView(user), inviteSent: invite === 'sent', invite })
  })

  // Sends the invitation again (lost email, link expired): a new link, the old one stops working.
  app.post('/api/admin/users/:id/invite', { config: adminOnly }, async (request, reply) => {
    if (!UUID.test(request.params.id)) return sendError(reply, 404)
    const user = await oneUser(db, request.params.id)
    if (!user || user.status !== 'active') return sendError(reply, 404)
    const invite = await sendInvite(app, user.id, logLine, user.role)
    await log(db, request, { tenantId: user.tenantId, action: 'user.invite_sent', entityType: 'user', entityId: user.id, details: { result: invite } })
    if (invite === 'not_sent') return sendError(reply, 503, { message: 'The invitation could not be sent. Check the email settings (SMTP_USER and SMTP_PASS), then try again.' })
    return { inviteSent: invite === 'sent', invite }
  })

  app.patch('/api/admin/users/:id', { config: adminOnly }, async (request, reply) => {
    const input = parse(adminUserPatchSchema, request.body, reply)
    if (!input) return reply
    const id = request.params.id
    if (!UUID.test(id)) return sendError(reply, 404)
    if (id === request.user.id) return invalid(reply, input.role ? 'role' : 'status', 'Ask another admin to change your own account.')
    const result = await db.transaction(async (tx) => {
      const { rows } = await tx.query(`select id, role, status, tenant_id from users where id = $1 and status <> 'removed' for update`, [id])
      const u = rows[0]
      if (!u) return { status: 404 }
      if (input.role && input.role !== u.role) {
        if (!sameGroup(u.role, input.role)) {
          return { status: 422, field: 'role', message: 'Move people between admin and lead staff, or between owner and business staff.' }
        }
        await tx.query('update users set role = $2 where id = $1', [id, input.role])
        if (input.role === 'lead_staff') await joinPulse(tx, id)
        if (input.role === 'business_staff') {
          // A former owner keeps every business of the account, so nothing they worked on disappears.
          await tx.query(
            `insert into memberships (user_id, business_id) select $1, id from businesses where tenant_id = $2 on conflict do nothing`,
            [id, u.tenant_id],
          )
        }
        await log(tx, request, { tenantId: u.tenant_id, action: 'user.role_changed', entityType: 'user', entityId: id, details: { from: u.role, to: input.role } })
      }
      if (input.status && input.status !== u.status) {
        await tx.query('update users set status = $2 where id = $1', [id, input.status])
        await log(tx, request, {
          tenantId: u.tenant_id, action: input.status === 'suspended' ? 'user.suspended' : 'user.activated', entityType: 'user', entityId: id,
          level: input.status === 'suspended' ? 'warning' : 'info',
        })
      }
      return { status: 200, user: await oneUser(tx, id) }
    })
    if (result.status === 404) return sendError(reply, 404)
    if (result.status === 422) return invalid(reply, result.field, result.message)
    await app.sessions.removeForUser(id) // a new role or a suspension applies at once
    return userView(result.user)
  })

  app.post('/api/admin/users/:id/reset-mfa', { config: adminOnly }, async (request, reply) => {
    const id = request.params.id
    if (!UUID.test(id)) return sendError(reply, 404)
    if (id === request.user.id) return invalid(reply, 'mfa', 'Ask another admin to reset your own two-step sign-in.')
    const { rows } = await db.query(`select id, email, auth_user_id, tenant_id, mfa_enabled from users where id = $1 and status <> 'removed'`, [id])
    const u = rows[0]
    if (!u) return sendError(reply, 404)
    await provider.resetMfa({ email: u.email, authUserId: u.auth_user_id })
    await db.transaction(async (tx) => {
      await tx.query('update users set mfa_enabled = false where id = $1', [id])
      await log(tx, request, { tenantId: u.tenant_id, action: 'user.mfa_reset', entityType: 'user', entityId: id, level: 'warning' })
    })
    await app.sessions.removeForUser(id) // signed out; they set it up again at the next sign-in
    return userView(await oneUser(db, id))
  })
}

