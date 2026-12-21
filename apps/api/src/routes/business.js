import {
  AGENT_GUIDES,
  AGENT_LABELS,
  MAX_FAQS,
  PLANS,
  SUBSCRIBER_ROLES,
  appSettingsSchema,
  businessHoursPatchSchema,
  changeRequestCreateSchema,
  chatGreeting,
  fieldErrors,
  planByCode,
  teamInviteSchema,
} from '@pulse/shared'
import { sendInvite } from '../auth/invite.js'
import { sendError } from '../errors.js'
import { usageRows } from '../usage.js'
import { OVERDUE_SQL } from './leads.js'

// Business dashboard API (/api/app/*, docs/dashboards-plan.md step 3). Owners and business staff
// only; each route names its screen, so the auth plugin narrows request.scope to the businesses
// whose plan opens that screen for this person and answers 404 when there are none.
// Changes to plan, routing, FAQs or new businesses are requests to Pulse, never direct edits.

const screen = (name) => ({ access: SUBSCRIBER_ROLES, screen: name })
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PAGE = 25

/** Every plan a subscriber can ask for (Coming soon plans cannot be switched on). */
const LIVE_PLANS = PLANS.filter((p) => !p.comingSoon)

export default async function businessDashboardRoutes(app, { now = () => Date.now(), log: logLine = () => {} }) {
  const { db } = app

  const parse = (schema, value, reply) => {
    const parsed = schema.safeParse(value ?? {})
    if (!parsed.success) {
      sendError(reply, 422, { fieldErrors: fieldErrors(parsed.error) })
      return null
    }
    return parsed.data
  }

  const log = (q, request, { businessId = null, action, entityType, entityId, details = {} }) =>
    q.query(
      `insert into activity_log (tenant_id, business_id, actor_id, action, entity_type, entity_id, details)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [request.user.tenantId, businessId, request.user.id, action, entityType ?? null, entityId ?? null, JSON.stringify(details)],
    )

  const ids = (request) => request.scope.businessIds
  const inScope = (request, id) => typeof id === 'string' && UUID.test(id) && ids(request).includes(id)

  async function channelsOf(businessIds) {
    const { rows } = await db.query(
      `select business_id as "businessId", kind, state from channels where business_id = any($1::uuid[]) order by kind`,
      [businessIds],
    )
    return rows
  }

  async function subscriptionsOf(businessIds) {
    const { rows } = await db.query(
      `select s.business_id as "businessId", s.plan_code as "planCode", s.plan_version as "planVersion",
              s.activation_date::text as "activationDate", p.name as "planName", p.monthly_cents as "monthlyCents",
              p.setup_cents as "setupCents", p.allowances
         from subscriptions s join plans p on p.code = s.plan_code and p.version = s.plan_version
        where s.business_id = any($1::uuid[])`,
      [businessIds],
    )
    return rows
  }

  /** Each agent the plan switches on, with its state: channel agents follow their channel. */
  function agentsFor(planCode, channels) {
    const plan = planByCode(planCode)
    return (plan?.agents ?? []).map((key) => {
      const channel = channels.find((c) => c.kind === key)
      const state = key === 'saved_replies' ? 'manual' : (channel?.state ?? 'off')
      return { key, label: AGENT_LABELS[key], state }
    })
  }

  async function requestsOf(tenantId, { businessId } = {}) {
    const { rows } = await db.query(
      `select r.id, r.business_id as "businessId", r.kind, r.status, r.details, r.created_at as "createdAt",
              u.name as "requestedBy"
         from change_requests r left join users u on u.id = r.requested_by
        where r.tenant_id = $1 ${businessId ? 'and (r.business_id = $2)' : ''}
        order by r.created_at desc limit 50`,
      businessId ? [tenantId, businessId] : [tenantId],
    )
    return rows.map((r) => ({ ...r, createdAt: new Date(r.createdAt).toISOString() }))
  }

  // ---------- Overview ----------

  app.get('/api/app/overview', { config: screen('overview') }, async (request) => {
    const businessIds = ids(request)
    const counts = (
      await db.query(
        `select count(*) filter (where l.status = 'new')::int as new,
                count(*) filter (where l.status = 'follow_up_due')::int as "followUpDue",
                count(*) filter (where ${OVERDUE_SQL})::int as overdue,
                count(*) filter (where l.status = 'booked')::int as booked
           from leads l join businesses b on b.id = l.business_id
          where l.business_id = any($1::uuid[])`,
        [businessIds],
      )
    ).rows[0]
    const usage = await usageRows(db, { businessIds, now: new Date(now()) })
    const subs = await subscriptionsOf(businessIds)
    const details = await overviewDetails(businessIds)
    return {
      counts,
      businesses: usage.map((u) => {
        const sub = subs.find((s) => s.businessId === u.businessId)
        return { ...u, planName: sub?.planName ?? null, agents: agentsFor(sub?.planCode, u.channels), ...details(u.businessId) }
      }),
    }
  })

  // The business card on the overview (21 Dec 2026): the business's own details, its lead counts,
  // the next lead due, who works on it, and its last few lead events. All for businesses in scope.
  async function overviewDetails(businessIds) {
    const [info, counts, upcoming, staff, activity] = await Promise.all([
      db.query(
        `select id, time_zone as "timeZone", hours, callback_inbox as "callbackInbox" from businesses where id = any($1::uuid[])`,
        [businessIds],
      ),
      db.query(
        `select l.business_id as "businessId",
                count(*) filter (where l.status = 'new')::int as new,
                count(*) filter (where l.status = 'follow_up_due')::int as "followUpDue",
                count(*) filter (where ${OVERDUE_SQL})::int as overdue,
                count(*) filter (where l.status = 'booked')::int as booked,
                count(*) filter (where l.status not in ('booked', 'closed'))::int as open
           from leads l join businesses b on b.id = l.business_id
          where l.business_id = any($1::uuid[]) group by l.business_id`,
        [businessIds],
      ),
      db.query(
        `select distinct on (l.business_id) l.business_id as "businessId", l.id as "leadId", l.contact_name as "contactName",
                coalesce(l.next_action, l.request) as title, l.due_date::text as "dueDate", l.status
           from leads l join businesses b on b.id = l.business_id
          where l.business_id = any($1::uuid[]) and l.status not in ('closed')
            and l.due_date >= (now() at time zone b.time_zone)::date
          order by l.business_id, l.due_date, l.created_at`,
        [businessIds],
      ),
      db.query(
        `select m.business_id as "businessId", u.name from memberships m join users u on u.id = m.user_id
          where m.business_id = any($1::uuid[]) and u.status = 'active' order by u.name`,
        [businessIds],
      ),
      db.query(
        `select * from (
           select a.business_id as "businessId", a.action, a.details, a.created_at as at, u.name as "actorName",
                  l.contact_name as "contactName", l.id as "leadId",
                  row_number() over (partition by a.business_id order by a.created_at desc, a.id desc) as n
             from activity_log a left join users u on u.id = a.actor_id left join leads l on l.id = a.entity_id
            where a.business_id = any($1::uuid[]) and a.entity_type = 'lead'
              and a.action in ('lead.created', 'lead.assigned', 'lead.status_changed')
         ) x where n <= 5 order by at desc`,
        [businessIds],
      ),
    ])
    const empty = { new: 0, followUpDue: 0, overdue: 0, booked: 0, open: 0 }
    return (businessId) => {
      const own = (rows) => rows.filter((r) => r.businessId === businessId)
      const b = info.rows.find((r) => r.id === businessId)
      const { businessId: _c, ...leadCounts } = counts.rows.find((r) => r.businessId === businessId) ?? empty
      const next = upcoming.rows.find((r) => r.businessId === businessId)
      const events = own(activity.rows)
      return {
        timeZone: b?.timeZone ?? null,
        hours: b?.hours ?? {},
        callbackInbox: b?.callbackInbox ?? null,
        leadCounts: { ...empty, ...leadCounts },
        upcoming: next ? { leadId: next.leadId, contactName: next.contactName, title: next.title, dueDate: next.dueDate, status: next.status } : null,
        staff: own(staff.rows).map((r) => r.name),
        lastActivityAt: events[0] ? new Date(events[0].at).toISOString() : null,
        activity: events.map((e) => ({
          action: e.action,
          actorName: e.actorName, // null: the assistant (a lead that came in by itself)
          contactName: e.contactName,
          leadId: e.leadId,
          to: e.action === 'lead.status_changed' ? (e.details?.to ?? null) : e.action === 'lead.assigned' ? (e.details?.ownerName ?? null) : null,
          at: new Date(e.at).toISOString(),
        })),
      }
    }
  }

  // ---------- Calls (phone plans) ----------

  const OUTCOME = {
    callback: 'Callback requested',
    unclear: 'Caller could not choose a business',
    voicemail: 'Sent to voicemail',
    no_fallback: 'No fallback set',
    hung_up: 'Caller hung up',
    unavailable: 'Receptionist unavailable',
    no_number: 'No callback number given',
  }

  app.get('/api/app/calls', { config: screen('calls') }, async (request, reply) => {
    const { businessId } = request.query ?? {}
    const page = Math.max(1, Number.parseInt(request.query?.page ?? '1', 10) || 1)
    if (businessId && !inScope(request, businessId)) return sendError(reply, 404)
    const scope = businessId ? [businessId] : ids(request)
    const where = `where c.business_id = any($1::uuid[]) and c.state = 'ended'`
    const total = (await db.query(`select count(*)::int as n from voice_calls c ${where}`, [scope])).rows[0].n
    const { rows } = await db.query(
      `select c.id, c.business_id as "businessId", b.name as "businessName", c.started_at as "startedAt",
              c.outcome, c.ai_seconds as "aiSeconds", l.id as "leadId", l.ref as "leadRef",
              l.contact_name as "callerName", l.request as summary
         from voice_calls c join businesses b on b.id = c.business_id left join leads l on l.id = c.lead_id
        ${where} order by c.started_at desc limit ${PAGE} offset ${(page - 1) * PAGE}`,
      [scope],
    )
    const usage = await usageRows(db, { businessIds: scope, now: new Date(now()) })
    return {
      items: rows.map((r) => ({
        id: r.id,
        businessId: r.businessId,
        businessName: r.businessName,
        startedAt: new Date(r.startedAt).toISOString(),
        caller: r.callerName ?? 'Caller left no details',
        summary: r.summary ?? OUTCOME[r.outcome] ?? 'No summary',
        outcome: OUTCOME[r.outcome] ?? null,
        minutes: r.aiSeconds == null ? 0 : Math.round((r.aiSeconds / 60) * 10) / 10,
        leadId: r.leadId,
        leadRef: r.leadRef,
      })),
      total,
      page,
      pageSize: PAGE,
      usage: usage.map((u) => ({ businessId: u.businessId, businessName: u.businessName, used: u.voiceMinutesUsed, limit: u.voiceMinutesLimit, cycleStart: u.cycleStart, cycleEnd: u.cycleEnd })),
    }
  })

  // ---------- Chat widget (web chat plans) ----------

  app.get('/api/app/chat-widget', { config: screen('chat_widget') }, async (request) => {
    const scope = (await subscriptionsOf(ids(request)))
      .filter((s) => planByCode(s.planCode)?.agents.includes('web_chat'))
      .map((s) => s.businessId)
    if (!scope.length) return { items: [] }
    const { rows } = await db.query(
      `select b.id as "businessId", b.name as "businessName", b.fallback_destination as "fallbackDestination",
              w.state, w.site_key as "siteKey", w.allowed_domains as "allowedDomains",
              f.state as "formState"
         from businesses b
         left join channels w on w.business_id = b.id and w.kind = 'web_chat'
         left join channels f on f.business_id = b.id and f.kind = 'form'
        where b.id = any($1::uuid[]) order by b.name`,
      [scope],
    )
    const { rows: faqs } = await db.query(
      `select s.business_id as "businessId", f.question, f.answer
         from faq_sets s join faqs f on f.faq_set_id = s.id
        where s.business_id = any($1::uuid[])
          and s.version = (select max(version) from faq_sets x where x.business_id = s.business_id)
        order by f.position`,
      [scope],
    )
    const usage = await usageRows(db, { businessIds: scope, now: new Date(now()) })
    return {
      items: rows.map((r) => {
        const u = usage.find((x) => x.businessId === r.businessId)
        return {
          businessId: r.businessId,
          businessName: r.businessName,
          state: r.state ?? 'off',
          greeting: chatGreeting(r.businessName),
          faqs: faqs.filter((f) => f.businessId === r.businessId).map(({ question, answer }) => ({ question, answer })),
          fallback: { formState: r.formState ?? 'off', destination: r.fallbackDestination },
          siteKey: r.siteKey,
          allowedDomains: r.allowedDomains ?? [],
          sessionsUsed: u?.chatSessionsUsed ?? 0,
          sessionsLimit: u?.chatSessionsLimit ?? null,
          cycleEnd: u?.cycleEnd ?? null,
        }
      }),
    }
  })

  // ---------- Businesses and business detail (owners) ----------

  app.get('/api/app/businesses', { config: screen('businesses') }, async (request) => {
    const businessIds = ids(request)
    const { rows } = await db.query(
      `select b.id, b.name, b.time_zone as "timeZone", t.status
         from businesses b join tenants t on t.id = b.tenant_id
        where b.id = any($1::uuid[]) order by b.name`,
      [businessIds],
    )
    const subs = await subscriptionsOf(businessIds)
    const channels = await channelsOf(businessIds)
    return {
      items: rows.map((b) => {
        const sub = subs.find((s) => s.businessId === b.id)
        return { ...b, planCode: sub?.planCode ?? null, planName: sub?.planName ?? null, agents: agentsFor(sub?.planCode, channels.filter((c) => c.businessId === b.id)) }
      }),
      plans: LIVE_PLANS.map(({ code, name }) => ({ code, name })),
      requests: (await requestsOf(request.user.tenantId)).filter((r) => r.kind === 'new_business'),
    }
  })

  app.get('/api/app/businesses/:id', { config: screen('businesses') }, async (request, reply) => {
    if (!inScope(request, request.params.id)) return sendError(reply, 404)
    const { rows } = await db.query(
      `select id, name, time_zone as "timeZone", hours, callback_inbox as "callbackInbox",
              fallback_destination as "fallbackDestination"
         from businesses where id = $1`,
      [request.params.id],
    )
    const [sub] = await subscriptionsOf([request.params.id])
    const { rows: sets } = await db.query(
      `select id, version, approver_name as "approverName", approved_at as "approvedAt"
         from faq_sets where business_id = $1 order by version desc limit 1`,
      [request.params.id],
    )
    const items = sets.length
      ? (await db.query('select question, answer from faqs where faq_set_id = $1 order by position', [sets[0].id])).rows
      : []
    return {
      ...rows[0],
      planCode: sub?.planCode ?? null,
      planName: sub?.planName ?? null,
      faqLimit: sub?.allowances?.faqs ?? MAX_FAQS,
      faqs: sets.length
        ? { version: sets[0].version, approverName: sets[0].approverName, approvedAt: new Date(sets[0].approvedAt).toISOString(), items }
        : null,
      requests: await requestsOf(request.user.tenantId, { businessId: request.params.id }),
    }
  })

  // Hours and time zone are the owner's to change. Routing and FAQs go to Pulse for approval.
  app.patch('/api/app/businesses/:id', { config: screen('businesses') }, async (request, reply) => {
    if (!inScope(request, request.params.id)) return sendError(reply, 404)
    const input = parse(businessHoursPatchSchema, request.body, reply)
    if (!input) return reply
    const sets = []
    const values = [request.params.id]
    if (input.timeZone) {
      values.push(input.timeZone)
      sets.push(`time_zone = $${values.length}`)
    }
    if (input.hours) {
      values.push(JSON.stringify(input.hours))
      sets.push(`hours = $${values.length}`)
    }
    if (!sets.length) return sendError(reply, 422, { fieldErrors: { hours: ['Change the hours or the time zone.'] } })
    await db.transaction(async (tx) => {
      await tx.query(`update businesses set ${sets.join(', ')}, updated_at = now() where id = $1`, values)
      await log(tx, request, { businessId: request.params.id, action: 'business.updated', entityType: 'business', entityId: request.params.id, details: { fields: Object.keys(input) } })
    })
    return reply.code(204).send()
  })

  // ---------- Change requests (owners) ----------

  app.post('/api/app/change-requests', { config: { access: ['owner'] } }, async (request, reply) => {
    const input = parse(changeRequestCreateSchema, request.body, reply)
    if (!input) return reply
    const needs = ['plan_change', 'cancellation'].includes(input.kind) ? 'billing' : 'businesses'
    const reachable = request.businesses.filter((b) => b.screens.includes(needs)).map((b) => b.id)
    if (!reachable.length) return sendError(reply, 404)
    if (input.businessId && !reachable.includes(input.businessId)) return sendError(reply, 404)

    if (input.kind === 'new_business' || input.kind === 'plan_change') {
      if (!LIVE_PLANS.some((p) => p.code === input.details.planCode)) {
        return sendError(reply, 422, { fieldErrors: { planCode: ['Choose one of the plans available now.'] } })
      }
    }
    if (input.kind === 'plan_change') {
      const [sub] = await subscriptionsOf([input.businessId])
      if (sub?.planCode === input.details.planCode) {
        return sendError(reply, 422, { fieldErrors: { planCode: ['This business is already on that plan.'] } })
      }
    }
    if (input.kind === 'faqs') {
      const [sub] = await subscriptionsOf([input.businessId])
      const limit = sub?.allowances?.faqs ?? MAX_FAQS
      if (input.details.items.length > limit) {
        return sendError(reply, 422, { fieldErrors: { items: [`Your plan includes up to ${limit} FAQs.`] } })
      }
    }

    const pending = await db.query(
      `select 1 from change_requests where tenant_id = $1 and kind = $2 and status = 'pending'
          and business_id is not distinct from $3 and kind <> 'new_business'`,
      [request.user.tenantId, input.kind, input.businessId ?? null],
    )
    if (pending.rows.length) {
      return sendError(reply, 409, { message: 'A request like this is already waiting for Deskavo. You will hear back soon.' })
    }

    const created = await db.transaction(async (tx) => {
      const { rows } = await tx.query(
        `insert into change_requests (tenant_id, business_id, kind, details, requested_by)
         values ($1, $2, $3, $4, $5) returning id, created_at as "createdAt"`,
        [request.user.tenantId, input.businessId ?? null, input.kind, JSON.stringify(input.details), request.user.id],
      )
      // Kind and ids only: no FAQ text or contact details in the log.
      await log(tx, request, { businessId: input.businessId ?? null, action: 'change_request.created', entityType: 'change_request', entityId: rows[0].id, details: { kind: input.kind } })
      return rows[0]
    })
    return reply.code(201).send({
      id: created.id, kind: input.kind, businessId: input.businessId ?? null, status: 'pending',
      details: input.details, createdAt: new Date(created.createdAt).toISOString(),
    })
  })

  // ---------- Agents ----------

  app.get('/api/app/agents', { config: screen('agents') }, async (request) => {
    const businessIds = ids(request)
    const { rows } = await db.query('select id, name from businesses where id = any($1::uuid[]) order by name', [businessIds])
    const subs = await subscriptionsOf(businessIds)
    const channels = await channelsOf(businessIds)
    return {
      items: rows.map((b) => {
        const sub = subs.find((s) => s.businessId === b.id)
        return {
          businessId: b.id,
          businessName: b.name,
          planName: sub?.planName ?? null,
          agents: agentsFor(sub?.planCode, channels.filter((c) => c.businessId === b.id)).map((a) => ({ ...a, guide: AGENT_GUIDES[a.key] })),
        }
      }),
      comingSoon: PLANS.filter((p) => p.comingSoon).map(({ code, name }) => ({ code, name })),
    }
  })

  // ---------- Plan and billing (owners) ----------

  app.get('/api/app/billing', { config: screen('billing') }, async (request) => {
    const businessIds = ids(request)
    const { rows: tenant } = await db.query(
      `select name, setup_fee_received as "setupFeeReceived", invoice_status as "invoiceStatus" from tenants where id = $1`,
      [request.user.tenantId],
    )
    const { rows: names } = await db.query('select id, name from businesses where id = any($1::uuid[])', [businessIds])
    const usage = await usageRows(db, { businessIds, now: new Date(now()) })
    const subs = await subscriptionsOf(businessIds)
    return {
      account: tenant[0],
      items: subs
        .map((s) => {
          const u = usage.find((x) => x.businessId === s.businessId)
          return {
            businessId: s.businessId,
            businessName: names.find((n) => n.id === s.businessId)?.name,
            planCode: s.planCode,
            planName: s.planName,
            planVersion: s.planVersion,
            monthlyCents: s.monthlyCents,
            setupCents: s.setupCents,
            activationDate: s.activationDate,
            cycleStart: u?.cycleStart ?? null,
            cycleEnd: u?.cycleEnd ?? null,
          }
        })
        .sort((a, b) => a.businessName.localeCompare(b.businessName)),
      plans: LIVE_PLANS.map(({ code, name, monthlyCents, setupCents }) => ({ code, name, monthlyCents, setupCents })),
      requests: (await requestsOf(request.user.tenantId)).filter((r) => r.kind === 'plan_change' || r.kind === 'cancellation'),
    }
  })

  // ---------- Team (owners) ----------

  async function teamOf(tenantId) {
    const { rows } = await db.query(
      `select u.id, u.name, u.email, u.role, u.status,
              coalesce(array_agg(m.business_id) filter (where m.business_id is not null), '{}') as "businessIds"
         from users u left join memberships m on m.user_id = u.id
        where u.tenant_id = $1 and u.status <> 'removed'
        group by u.id order by u.role desc, u.name`,
      [tenantId],
    )
    return rows
  }

  app.get('/api/app/team', { config: screen('team') }, async (request) => ({ members: await teamOf(request.user.tenantId) }))

  app.post('/api/app/team', { config: screen('team') }, async (request, reply) => {
    const input = parse(teamInviteSchema, request.body, reply)
    if (!input) return reply
    if (!input.businessIds.every((id) => ids(request).includes(id))) return sendError(reply, 404)
    const taken = await db.query('select 1 from users where email = $1', [input.email])
    if (taken.rows.length) return sendError(reply, 409, { fieldErrors: { email: ['Someone already uses this email. Use a different one.'] } })

    const user = await db.transaction(async (tx) => {
      const { rows } = await tx.query(
        `insert into users (email, name, role, tenant_id) values ($1, $2, 'business_staff', $3) returning id`,
        [input.email, input.name, request.user.tenantId],
      )
      for (const businessId of input.businessIds) {
        await tx.query('insert into memberships (user_id, business_id) values ($1, $2)', [rows[0].id, businessId])
      }
      await log(tx, request, { action: 'team.invited', entityType: 'user', entityId: rows[0].id, details: { businesses: input.businessIds.length } })
      return rows[0]
    })
    // Their invitation: a one-time link to set a password (auth/accountEmails.js).
    await sendInvite(app, user.id, logLine, 'business_staff')
    return reply.code(201).send((await teamOf(request.user.tenantId)).find((m) => m.id === user.id))
  })

  app.delete('/api/app/team/:id', { config: screen('team') }, async (request, reply) => {
    const id = request.params.id
    if (!UUID.test(id) || id === request.user.id) return sendError(reply, 404)
    const { rows } = await db.query(
      `select id from users where id = $1 and tenant_id = $2 and role = 'business_staff' and status <> 'removed'`,
      [id, request.user.tenantId],
    )
    if (!rows.length) return sendError(reply, 404)
    await db.transaction(async (tx) => {
      await tx.query(`update users set status = 'removed' where id = $1`, [id])
      await tx.query('delete from memberships where user_id = $1', [id])
      await log(tx, request, { action: 'team.removed', entityType: 'user', entityId: id })
    })
    await app.sessions.removeForUser(id) // signed out everywhere, at once
    return reply.code(204).send()
  })

  // ---------- Settings ----------

  app.get('/api/app/settings', { config: screen('settings') }, async (request) => {
    const { rows } = await db.query('select notify_email as "notifyEmail", mfa_enabled as "mfaEnabled", email from users where id = $1', [request.user.id])
    return rows[0]
  })

  app.patch('/api/app/settings', { config: screen('settings') }, async (request, reply) => {
    const input = parse(appSettingsSchema, request.body, reply)
    if (!input) return reply
    await db.query('update users set notify_email = $2 where id = $1', [request.user.id, input.notifyEmail])
    return { notifyEmail: input.notifyEmail }
  })
}
