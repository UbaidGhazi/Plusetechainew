// In-memory stand-in for the API's data layer, built from the same synthetic seed as the
// database. Dev-only: used by the MSW handlers so screens can be built before apps/api exists.
// It follows the rules in docs/api.md (business scope, 404 not 403, versions, idempotency).
import { buildSeed } from '@pulse/db/seed-data'
import {
  AGENT_GUIDES,
  AGENT_LABELS,
  APP_SCREENS,
  APP_SCREEN_LABELS,
  CHANNEL_KINDS,
  CLOSABLE_SCREENS,
  planScreens,
  CHAT_REPLIES_PER_SESSION,
  LEAD_CHANNEL_LABELS,
  LEAD_STATUS_LABELS,
  MAX_FAQS,
  PLANS,
  ROLE_HOMES,
  SUBSCRIBER_ROLES,
  USAGE_WARN_RATIO,
  chatGreeting,
  screensFor,
  unionScreens,
  cycleFor,
  dueDateProblem,
  isOverdue,
  matchFaq,
  nextBusinessDay,
  planByCode,
  previousCycle,
  toCsv,
  addDays,
  todayIn,
  COMPLAINT_NEXT_ACTION,
  inquiryText,
} from '@pulse/shared'

const DAY = 86_400_000

export function createStore({ now = () => new Date() } = {}) {
  const db = structuredClone(buildSeed({ now: now() }))
  let activityId = 0
  db.activity = db.activity.map((a) => ({ ...a, id: ++activityId }))
  const inquiryKeys = new Map() // idempotencyKey -> response
  const chatSessions = new Map() // sessionId -> replies used

  const nowIso = () => now().toISOString()
  const byId = (list, id) => list.find((x) => x.id === id) ?? null
  const business = (id) => byId(db.businesses, id)
  const tenantOf = (businessId) => byId(db.tenants, business(businessId)?.tenantId)
  const user = (id) => byId(db.users, id)
  const todayFor = (businessId) => todayIn(business(businessId).timeZone, now())
  const newId = () => crypto.randomUUID()

  function log(entry) {
    db.activity.push({ id: ++activityId, level: 'info', details: {}, actorId: null, tenantId: null, businessId: null, entityType: null, entityId: null, createdAt: nowIso(), ...entry })
  }

  // ---------- access ----------

  function userByEmail(email) {
    return db.users.find((u) => u.email === email?.toLowerCase()) ?? null
  }

  // Same rules as businessesFor in apps/api/src/auth/plugin.js.
  const memberOf = (u) => db.memberships.filter((m) => m.userId === u.id).map((m) => m.businessId)
  const internal = (businessId) => Boolean(tenantOf(businessId)?.internal)
  /** Businesses the user can see, before any screen check. */
  function visible(u) {
    if (u.role === 'admin') return db.businesses.map((b) => b.id)
    if (u.role === 'lead_staff') return memberOf(u).filter(internal)
    if (u.role === 'owner') return db.businesses.filter((b) => b.tenantId === u.tenantId).map((b) => b.id)
    return memberOf(u).filter((id) => business(id).tenantId === u.tenantId)
  }
  const subscriptionOf = (businessId) => db.subscriptions.find((s) => s.businessId === businessId) ?? null
  function screensOf(u, businessId) {
    if (u.role === 'lead_staff') return ['leads']
    if (u.role === 'admin') return []
    if (tenantOf(businessId)?.status === 'onboarding') return [] // only the setup page (step 6)
    const sub = subscriptionOf(businessId)
    // A WhatsApp number Deskavo added opens the WhatsApp screen (plan Section 12 test build), as in the API.
    const extraAgents = db.channels.some((c) => c.businessId === businessId && c.kind === 'whatsapp') ? ['whatsapp'] : []
    return screensFor(u.role, sub && { ...sub, extraAgents })
  }
  /** Businesses the user may reach through one screen (leads by default): all for admins. */
  function scope(u, screen = 'leads') {
    if (u.role === 'admin') return db.businesses.map((b) => b.id)
    return visible(u).filter((id) => screensOf(u, id).includes(screen))
  }
  const inScope = (u, businessId) => scope(u).includes(businessId)

  function me(u) {
    const ids = visible(u)
    const tenant = SUBSCRIBER_ROLES.includes(u.role) ? tenantOf(ids[0]) : null
    const businesses = ids.map((id) => business(id)).map((b) => ({
      id: b.id, name: b.name, timeZone: b.timeZone, planCode: subscriptionOf(b.id)?.planCode ?? null, screens: screensOf(u, b.id),
    }))
    return {
      user: { id: u.id, name: u.name, email: u.email, role: u.role },
      home: ROLE_HOMES[u.role],
      tenant: tenant ? { id: tenant.id, name: tenant.name, status: tenant.status } : null,
      businesses,
      screens: SUBSCRIBER_ROLES.includes(u.role) ? unionScreens(businesses.map((b) => b.screens)) : [],
    }
  }

  // ---------- views ----------

  function leadView(l) {
    return {
      id: l.id,
      ref: l.ref,
      businessId: l.businessId,
      businessName: business(l.businessId).name,
      channel: l.channel,
      contact: { name: l.contactName, email: l.contactEmail, phone: l.contactPhone },
      request: l.request,
      ownerId: l.ownerId,
      ownerName: l.ownerId ? user(l.ownerId).name : null,
      status: l.status,
      nextAction: l.nextAction,
      dueDate: l.dueDate,
      overdue: isOverdue(l, todayFor(l.businessId)),
      createdAt: l.createdAt,
      updatedAt: l.updatedAt,
      version: l.version,
    }
  }

  const channelView = (c) => ({
    id: c.id, businessId: c.businessId, kind: c.kind, state: c.state,
    monthlyLimit: c.monthlyLimit, allowedDomains: c.allowedDomains, phoneNumber: c.phoneNumber,
    ...(c.kind === 'whatsapp' ? { linkStatus: c.linkStatus ?? null, linkSeenAt: c.linkSeenAt ?? null } : {}),
  })

  const businessView = (b) => ({
    id: b.id, tenantId: b.tenantId, name: b.name, timeZone: b.timeZone, hours: b.hours,
    callbackInbox: b.callbackInbox, fallbackDestination: b.fallbackDestination,
    channels: db.channels.filter((c) => c.businessId === b.id).map(channelView),
  })

  const tenantView = (t) => ({
    id: t.id, name: t.name, status: t.status, planCode: t.planCode, planVersion: t.planVersion,
    setupFeeCents: t.setupFeeCents, monthlyRateCents: t.monthlyRateCents, allowances: t.allowances,
    privateException: t.privateException, activationDate: t.activationDate, billingDay: t.billingDay,
    setupFeeReceived: Boolean(t.setupFeeReceived), invoiceStatus: t.invoiceStatus ?? 'not_sent', internal: Boolean(t.internal),
    businesses: db.businesses.filter((b) => b.tenantId === t.id).map(businessView),
  })

  const actorView = (id) => (id ? { id, name: user(id)?.name ?? 'Unknown' } : null)
  const activityView = (a) => ({
    id: a.id, action: a.action, level: a.level, actor: actorView(a.actorId),
    tenantId: a.tenantId ?? null, businessId: a.businessId ?? null,
    entityType: a.entityType ?? null, entityId: a.entityId ?? null,
    details: a.details, createdAt: a.createdAt,
  })

  // ---------- leads ----------

  function visibleLeads(u, query = {}) {
    const ids = query.businessId ? scope(u).filter((id) => id === query.businessId) : scope(u)
    return db.leads.filter((l) => ids.includes(l.businessId)).map(leadView)
  }

  function sortLeads(a, b) {
    if (a.overdue !== b.overdue) return a.overdue ? -1 : 1
    if (a.dueDate !== b.dueDate) {
      if (!a.dueDate) return 1
      if (!b.dueDate) return -1
      return a.dueDate.localeCompare(b.dueDate)
    }
    return b.createdAt.localeCompare(a.createdAt)
  }

  function filterLeads(u, query) {
    let items = visibleLeads(u, query)
    const isDone = (l) => l.status === 'booked' || l.status === 'closed'
    if (query.tab === 'open') items = items.filter((l) => !isDone(l))
    if (query.tab === 'done') items = items.filter(isDone)
    if (query.tab === 'overdue') items = items.filter((l) => l.overdue)
    if (query.tab === 'mine') items = items.filter((l) => l.ownerId === u.id)
    if (query.status) items = items.filter((l) => l.status === query.status)
    if (query.channel) items = items.filter((l) => l.channel === query.channel)
    if (query.overdue != null) items = items.filter((l) => l.overdue === query.overdue)
    if (query.owner === 'me') items = items.filter((l) => l.ownerId === u.id)
    else if (query.owner === 'none') items = items.filter((l) => !l.ownerId)
    else if (query.owner) items = items.filter((l) => l.ownerId === query.owner)
    if (query.q) {
      const q = query.q.toLowerCase()
      items = items.filter((l) =>
        [l.ref, l.contact.name, l.contact.email, l.contact.phone, l.request].some((v) => v?.toLowerCase().includes(q)),
      )
    }
    return items.sort(sortLeads)
  }

  function listLeads(u, query) {
    const all = visibleLeads(u, query)
    const items = filterLeads(u, query)
    const start = (query.page - 1) * query.pageSize
    return {
      items: items.slice(start, start + query.pageSize),
      total: items.length,
      page: query.page,
      pageSize: query.pageSize,
      counts: {
        new: all.filter((l) => l.status === 'new').length,
        followUpDue: all.filter((l) => l.status === 'follow_up_due').length,
        overdue: all.filter((l) => l.overdue).length,
        booked: all.filter((l) => l.status === 'booked').length,
        inProgress: all.filter((l) => l.status === 'in_progress').length,
        open: all.filter((l) => l.status !== 'booked' && l.status !== 'closed').length,
        done: all.filter((l) => l.status === 'booked' || l.status === 'closed').length,
      },
    }
  }

  function exportLeads(u, query) {
    return toCsv(filterLeads(u, query), [
      ['Reference', (l) => l.ref],
      ['Business', (l) => l.businessName],
      ['Channel', (l) => LEAD_CHANNEL_LABELS[l.channel]],
      ['Created', (l) => l.createdAt],
      ['Contact name', (l) => l.contact.name],
      ['Email', (l) => l.contact.email],
      ['Phone', (l) => l.contact.phone],
      ['Request', (l) => l.request],
      ['Owner', (l) => l.ownerName],
      ['Status', (l) => LEAD_STATUS_LABELS[l.status]],
      ['Next action', (l) => l.nextAction],
      ['Due date', (l) => l.dueDate],
      ['Overdue', (l) => (l.overdue ? 'Yes' : 'No')],
    ])
  }

  /** Raw lead row if the user may see it, else null (callers answer 404). */
  function findLead(u, id) {
    const l = byId(db.leads, id)
    return l && inScope(u, l.businessId) ? l : null
  }

  const getLead = (u, id) => {
    const l = findLead(u, id)
    return l ? leadView(l) : null
  }

  /** GET /api/members: active people in the user's businesses, with only those business ids. */
  function members(u) {
    const ids = scope(u)
    return db.users
      .filter((x) => x.status === 'active')
      .map((x) => ({ id: x.id, name: x.name, businessIds: db.memberships.filter((m) => m.userId === x.id && ids.includes(m.businessId)).map((m) => m.businessId).sort() }))
      .filter((x) => x.businessIds.length)
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  const isMember = (userId, businessId) => db.memberships.some((m) => m.userId === userId && m.businessId === businessId)

  /** Returns { lead } or { error: 'not_found' | 'conflict' | 'invalid', ... }. */
  function patchLead(u, id, patch) {
    const l = findLead(u, id)
    if (!l) return { error: 'not_found' }
    if (patch.version !== l.version) return { error: 'conflict', current: leadView(l) }

    const next = { ...l }
    if (patch.ownerId !== undefined) {
      if (patch.ownerId && !isMember(patch.ownerId, l.businessId)) {
        return { error: 'invalid', fieldErrors: { ownerId: ['Choose someone from this business.'] } }
      }
      next.ownerId = patch.ownerId
    }
    if (patch.status !== undefined) next.status = patch.status
    if (patch.nextAction !== undefined) next.nextAction = patch.nextAction || null
    if (patch.dueDate !== undefined) next.dueDate = patch.dueDate
    if (patch.request !== undefined) next.request = patch.request
    if (patch.contact) {
      if (patch.contact.name !== undefined) next.contactName = patch.contact.name
      if (patch.contact.email !== undefined) next.contactEmail = patch.contact.email ?? null
      if (patch.contact.phone !== undefined) next.contactPhone = patch.contact.phone ?? null
      if (!next.contactEmail && !next.contactPhone) {
        return { error: 'invalid', fieldErrors: { 'contact.email': ['Enter an email or phone number.'] } }
      }
    }
    const due = dueDateProblem(next)
    if (due) return { error: 'invalid', fieldErrors: { dueDate: [due] } }

    const base = { tenantId: tenantOf(l.businessId).id, businessId: l.businessId, actorId: u.id, entityType: 'lead', entityId: l.id }
    if (next.ownerId !== l.ownerId) {
      log({ ...base, action: 'lead.assigned', details: { ownerId: next.ownerId, ownerName: next.ownerId ? user(next.ownerId).name : null } })
      if (next.ownerId) log({ ...base, action: 'notification.sent', details: { to: 'owner', channel: 'email' } })
    }
    if (next.status !== l.status) log({ ...base, action: 'lead.status_changed', details: { from: l.status, to: next.status } })
    const corrected = ['contactName', 'contactEmail', 'contactPhone', 'request'].filter((k) => next[k] !== l[k])
    if (corrected.length) log({ ...base, action: 'lead.corrected', details: { fields: corrected } }) // names only, no values
    for (const k of ['nextAction', 'dueDate']) {
      if (next[k] !== l[k]) log({ ...base, action: 'lead.updated', details: { field: k, from: l[k], to: next[k] } })
    }

    Object.assign(l, next, { version: l.version + 1, updatedAt: nowIso() })
    return { lead: leadView(l) }
  }

  function insertLead(fields) {
    const ref = `PL-${String(1001 + db.leads.length).padStart(6, '0')}`
    const l = {
      id: newId(), ref, ownerId: null, status: 'new', nextAction: null, idempotencyKey: null,
      createdAt: nowIso(), updatedAt: nowIso(), version: 1, ...fields,
    }
    db.leads.push(l)
    log({ tenantId: tenantOf(l.businessId).id, businessId: l.businessId, actorId: fields.createdBy ?? null, action: 'lead.created', entityType: 'lead', entityId: l.id, details: { channel: l.channel } })
    delete l.createdBy
    return l
  }

  /** Returns { lead } or { error }. */
  function createManualLead(u, input) {
    if (!inScope(u, input.businessId)) return { error: 'not_found' }
    if (input.ownerId && !isMember(input.ownerId, input.businessId)) {
      return { error: 'invalid', fieldErrors: { ownerId: ['Choose someone from this business.'] } }
    }
    const l = insertLead({
      businessId: input.businessId, channel: input.source ?? 'manual', contactName: input.name,
      contactEmail: input.email ?? null, contactPhone: input.phone ?? null, request: input.request,
      ownerId: input.ownerId ?? null, status: input.status, nextAction: input.nextAction ?? null,
      dueDate: input.dueDate ?? null, createdBy: u.id,
    })
    return { lead: leadView(l) }
  }

  const listNotes = (leadId) =>
    db.notes
      .filter((n) => n.leadId === leadId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((n) => ({ id: n.id, leadId: n.leadId, author: actorView(n.authorId), body: n.body, createdAt: n.createdAt }))

  function addNote(u, leadId, body) {
    const n = { id: newId(), leadId, authorId: u.id, body, createdAt: nowIso() }
    db.notes.push(n)
    return { id: n.id, leadId, author: actorView(u.id), body, createdAt: n.createdAt }
  }

  const history = (leadId) =>
    db.activity.filter((a) => a.entityType === 'lead' && a.entityId === leadId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map(activityView)

  // ---------- inquiries (public) ----------

  /** Returns { status: 201 | 200, body }. One submission makes one lead (spec 9). */
  function createInquiry(input) {
    const seen = inquiryKeys.get(input.idempotencyKey)
    if (seen) return { status: 200, body: seen }

    const businessId = db.businesses[0].id // Pulse Tech AI Sales
    const since = now().getTime() - DAY
    const contactMatch = (l) =>
      (input.email && l.contactEmail === input.email) || (input.phone && l.contactPhone === input.phone)
    const duplicate = db.leads.find(
      (l) => l.businessId === businessId && l.channel === 'web_form' && contactMatch(l) && l.request === inquiryText(input) && Date.parse(l.createdAt) >= since,
    )
    if (duplicate) {
      const body = { leadId: duplicate.id, reference: duplicate.ref }
      inquiryKeys.set(input.idempotencyKey, body)
      return { status: 200, body }
    }

    const request = inquiryText(input)
    const l = insertLead({
      businessId, channel: 'web_form', contactName: input.name, contactEmail: input.email ?? null,
      contactPhone: input.phone ?? null, request, dueDate: nextBusinessDay(todayFor(businessId)),
      idempotencyKey: input.idempotencyKey,
      nextAction: input.complaintTopic ? COMPLAINT_NEXT_ACTION : input.package ? `Discuss package: ${input.package}` : 'Reply to inquiry',
    })
    const body = { leadId: l.id, reference: l.ref }
    inquiryKeys.set(input.idempotencyKey, body)
    return { status: 201, body }
  }

  // ---------- usage ----------

  function usage(u, query) {
    let ids = query.businessId ? scope(u, 'usage').filter((id) => id === query.businessId) : scope(u, 'usage')
    if (query.tenantId) ids = ids.filter((id) => business(id).tenantId === query.tenantId)
    const rows = usageRowsFor(ids, query.cycle)
    return { cycle: rows[0] ? { start: rows[0].cycleStart, end: rows[0].cycleEnd } : cycleFor(todayIn('America/Toronto', now()), 1), rows }
  }

  function usageRowsFor(ids, cycleQuery) {
    let cycle = null
    const rows = ids.map((businessId) => {
      const t = tenantOf(businessId)
      const today = todayFor(businessId)
      const c =
        cycleQuery === 'current' ? cycleFor(today, t.billingDay)
          : cycleQuery === 'previous' ? previousCycle(today, t.billingDay)
            : cycleFor(cycleQuery, t.billingDay)
      cycle ??= c
      const inCycle = db.usageEvents.filter((e) => {
        const day = e.occurredAt.slice(0, 10)
        return e.businessId === businessId && day >= c.start && day <= c.end
      })
      const sum = (kind) => Math.round(inCycle.filter((e) => e.kind === kind).reduce((n, e) => n + Number(e.quantity), 0) * 100) / 100
      // Same order as apps/api/src/usage.js: the channel's cap, then the agreed allowance, then the plan's.
      const s = subscriptionOf(businessId)
      const allowances = { ...(planVersion(s?.planCode, s?.planVersion)?.allowances ?? {}), ...(t.allowances ?? {}) }
      const cap = (kind, allowance) => db.channels.find((ch) => ch.businessId === businessId && ch.kind === kind)?.monthlyLimit ?? allowance ?? null
      return {
        businessId,
        tenantId: t.id,
        businessName: business(businessId).name,
        cycleStart: c.start,
        cycleEnd: c.end,
        voiceMinutesUsed: sum('voice_minutes'),
        voiceMinutesLimit: cap('voice', allowances.voiceMinutes),
        chatSessionsUsed: sum('chat_session'),
        chatSessionsLimit: cap('web_chat', allowances.chatSessions),
        channels: db.channels.filter((ch) => ch.businessId === businessId).map((ch) => ({ kind: ch.kind, state: ch.state })),
      }
    })
    return rows
  }

  const usageCsv = (data) =>
    toCsv(data.rows, [
      ['Business', (r) => r.businessName],
      ['Cycle start', (r) => r.cycleStart],
      ['Cycle end', (r) => r.cycleEnd],
      ['Voice minutes used', (r) => r.voiceMinutesUsed],
      ['Voice minutes limit', (r) => r.voiceMinutesLimit],
      ['Chat sessions used', (r) => r.chatSessionsUsed],
      ['Chat sessions limit', (r) => r.chatSessionsLimit],
    ])

  function hasUsageWarning(tenantId) {
    const admin = db.users.find((x) => x.role === 'admin')
    const rows = usage(admin, { cycle: 'current' }).rows.filter((r) => business(r.businessId).tenantId === tenantId)
    return rows.some(
      (r) =>
        (r.voiceMinutesLimit && r.voiceMinutesUsed >= r.voiceMinutesLimit * USAGE_WARN_RATIO) ||
        (r.chatSessionsLimit && r.chatSessionsUsed >= r.chatSessionsLimit * USAGE_WARN_RATIO),
    )
  }

  // ---------- tenant and admin ----------

  const staffTenant = (u) => {
    const t = tenantOf(scope(u)[0])
    return t ? { id: t.id, name: t.name, status: t.status, businesses: db.businesses.filter((b) => b.tenantId === t.id && inScope(u, b.id)).map(businessView) } : null
  }

  const listTenants = (q) =>
    db.tenants
      .filter((t) => !q || t.name.toLowerCase().includes(q.toLowerCase()))
      .map((t) => ({
        id: t.id, name: t.name, planCode: t.planCode, status: t.status,
        channels: db.businesses.filter((b) => b.tenantId === t.id).flatMap((b) =>
          db.channels.filter((c) => c.businessId === b.id).map((c) => ({ businessName: b.name, kind: c.kind, state: c.state })),
        ),
        usageWarning: hasUsageWarning(t.id),
      }))

  const getTenant = (id) => {
    const t = byId(db.tenants, id)
    return t ? tenantView(t) : null
  }

  function createTenant(u, input) {
    const t = {
      id: newId(), name: input.name, status: 'active', planCode: input.planCode, planVersion: input.planVersion,
      setupFeeCents: input.setupFeeCents, monthlyRateCents: input.monthlyRateCents, allowances: input.allowances,
      privateException: input.privateException, activationDate: input.activationDate, billingDay: input.billingDay,
    }
    db.tenants.push(t)
    for (const b of input.businesses) {
      const businessId = newId()
      db.businesses.push({ id: businessId, tenantId: t.id, name: b.name, timeZone: b.timeZone, hours: {}, callbackInbox: null, fallbackDestination: null })
      db.channels.push({ id: newId(), businessId, kind: 'form', state: 'on', monthlyLimit: null, siteKey: null, allowedDomains: [], phoneNumber: null })
      db.subscriptions.push({ businessId, tenantId: t.id, planCode: t.planCode, planVersion: t.planVersion, activationDate: t.activationDate, billingDay: t.billingDay, closedScreens: [] })
    }
    log({ tenantId: t.id, actorId: u.id, action: 'tenant.created', entityType: 'tenant', entityId: t.id, details: { planCode: t.planCode } })
    return tenantView(t)
  }

  const NEXT_STATUS = { activate: 'active', suspend: 'suspended', cancel: 'cancelled' }
  function changeTenantStatus(u, id, { action, reason }) {
    const t = byId(db.tenants, id)
    if (!t) return { error: 'not_found' }
    const to = NEXT_STATUS[action]
    if (t.status === 'onboarding' && to !== 'cancelled') {
      return { error: 'conflict', message: 'This account is still setting up. Approve its activation request in Approvals, or cancel it.' }
    }
    if (t.status === to) return { error: 'conflict' }
    const from = t.status
    t.status = to
    if (to !== 'active') {
      for (const b of db.businesses.filter((x) => x.tenantId === id)) {
        for (const c of db.channels.filter((x) => x.businessId === b.id)) {
          // Suspend: live channels go to the fallback destination. Cancel: everything off.
          if (to === 'suspended' && c.state === 'on') c.state = 'fallback'
          if (to === 'cancelled') c.state = 'off'
        }
      }
    }
    log({ tenantId: id, actorId: u.id, action: `tenant.${action === 'activate' ? 'activated' : action === 'suspend' ? 'suspended' : 'cancelled'}`, entityType: 'tenant', entityId: id, level: to === 'active' ? 'info' : 'warning', details: { from, to, reason: reason ?? null } })
    return { tenant: tenantView(t) }
  }

  function updateBusiness(u, id, changes, action) {
    const b = business(id)
    if (!b) return null
    Object.assign(b, changes)
    log({ tenantId: b.tenantId, businessId: id, actorId: u.id, action, entityType: 'business', entityId: id, details: { fields: Object.keys(changes) } })
    return businessView(b)
  }

  function liveFaqs(businessId) {
    const sets = db.faqSets.filter((s) => s.businessId === businessId).sort((a, b) => b.version - a.version)
    const live = sets[0]
    return {
      live: live
        ? { version: live.version, approverName: live.approverName, approvedAt: live.approvedAt, items: db.faqs.filter((f) => f.faqSetId === live.id).sort((a, b) => a.position - b.position).map(({ question, answer }) => ({ question, answer })) }
        : null,
      versions: sets.map((s) => ({ version: s.version, approverName: s.approverName, approvedAt: s.approvedAt })),
    }
  }

  function publishFaqs(u, businessId, { approverName, items }) {
    const b = business(businessId)
    if (!b) return null
    const version = Math.max(0, ...db.faqSets.filter((s) => s.businessId === businessId).map((s) => s.version)) + 1
    const set = { id: newId(), businessId, version, approverName, approvedAt: nowIso(), createdBy: u.id }
    db.faqSets.push(set)
    items.forEach((it, i) => db.faqs.push({ id: newId(), faqSetId: set.id, position: i + 1, ...it }))
    log({ tenantId: b.tenantId, businessId, actorId: u.id, action: 'faq.published', entityType: 'faq_set', entityId: set.id, details: { version, items: items.length } })
    return { version, approverName, approvedAt: set.approvedAt, items }
  }

  function updateChannel(u, id, changes) {
    const c = byId(db.channels, id)
    if (!c) return null
    const from = c.state
    Object.assign(c, changes)
    const b = business(c.businessId)
    log({ tenantId: b.tenantId, businessId: b.id, actorId: u.id, action: 'channel.state_changed', entityType: 'channel', entityId: id, level: c.state === 'off' ? 'warning' : 'info', details: { kind: c.kind, from, to: c.state, monthlyLimit: c.monthlyLimit } })
    return channelView(c)
  }

  // WhatsApp numbers (plan Section 12, step 8), as the API does them.
  function addWhatsApp(u, businessId, { phoneNumber, monthlyLimit }) {
    const b = business(businessId)
    if (!b) return { status: 404 }
    const fail = (message) => ({ status: 409, fieldErrors: { phoneNumber: [message] } })
    if (db.channels.some((c) => c.businessId === businessId && c.kind === 'whatsapp')) return fail('This business already has a WhatsApp number.')
    const clash = db.channels.find((c) => c.phoneNumber && c.phoneNumber.replace(/\D/g, '') === phoneNumber)
    if (clash?.kind === 'voice') return fail('That is a voice receptionist number. Use the business’s own WhatsApp number.')
    if (clash) return fail('Another business already uses this WhatsApp number.')
    const c = { id: newId(), businessId, kind: 'whatsapp', state: 'on', monthlyLimit, siteKey: null, allowedDomains: [], phoneNumber, linkStatus: null, linkSeenAt: null }
    db.channels.push(c)
    log({ tenantId: b.tenantId, businessId, actorId: u.id, action: 'channel.whatsapp_added', entityType: 'channel', entityId: c.id, details: { numberEnding: phoneNumber.slice(-4), monthlyLimit } })
    return { status: 201, channel: channelView(c) }
  }

  function whatsAppNumbers() {
    const items = db.channels
      .filter((c) => c.kind === 'whatsapp')
      .map((c) => {
        const b = business(c.businessId)
        const t = byId(db.tenants, b.tenantId)
        const leads = db.leads.filter((l) => l.businessId === b.id && l.channel === 'whatsapp')
        return {
          id: c.id, state: c.state, phoneNumber: c.phoneNumber, linkStatus: c.linkStatus ?? null, linkSeenAt: c.linkSeenAt ?? null,
          businessId: b.id, businessName: b.name, tenantId: t.id, tenantName: t.name, tenantStatus: t.status, lastMessageAt: null,
          newLeads: leads.filter((l) => l.status === 'new').length, leads30Days: leads.length,
          conversationsUsed: 0, conversationsLimit: c.monthlyLimit, cycleEnd: null,
        }
      })
    return { items }
  }

  function listActivity({ level, tenantId, page = 1, pageSize = 50 } = {}) {
    const items = db.activity
      .filter((a) => (!level || a.level === level) && (!tenantId || a.tenantId === tenantId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id)
    return { items: items.slice((page - 1) * pageSize, page * pageSize).map(activityView), total: items.length, page, pageSize }
  }

  // ---------- business dashboard (/api/app, same shapes as apps/api/src/routes/business.js) ----------

  const LIVE_PLANS = PLANS.filter((p) => !p.comingSoon)
  const CALL_OUTCOMES = {
    callback: 'Callback requested',
    unclear: 'Caller could not choose a business',
    voicemail: 'Sent to voicemail',
    no_fallback: 'No fallback set',
    hung_up: 'Caller hung up',
    unavailable: 'Receptionist unavailable',
    no_number: 'No callback number given',
  }
  const planOf = (businessId) => {
    const s = subscriptionOf(businessId)
    return s ? planByCode(s.planCode) : null
  }
  const channelsOf = (businessId) => db.channels.filter((c) => c.businessId === businessId).map((c) => ({ businessId, kind: c.kind, state: c.state }))
  function agentsOf(businessId) {
    const channels = channelsOf(businessId)
    return (planOf(businessId)?.agents ?? []).map((key) => ({
      key, label: AGENT_LABELS[key],
      state: key === 'saved_replies' ? 'manual' : (channels.find((c) => c.kind === key)?.state ?? 'off'),
    }))
  }
  const byName = (ids) => ids.map(business).sort((a, b) => a.name.localeCompare(b.name))
  const usageById = (ids) => usageRowsFor(ids, 'current')
  function requestsOf(tenantId, businessId) {
    return db.changeRequests
      .filter((r) => r.tenantId === tenantId && (!businessId || r.businessId === businessId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => ({ id: r.id, businessId: r.businessId, kind: r.kind, status: r.status, details: r.details, createdAt: r.createdAt, requestedBy: user(r.requestedBy)?.name ?? null }))
  }

  function appOverview(u) {
    const ids = scope(u, 'overview')
    const leads = db.leads.filter((l) => ids.includes(l.businessId)).map(leadView)
    return {
      counts: {
        new: leads.filter((l) => l.status === 'new').length,
        followUpDue: leads.filter((l) => l.status === 'follow_up_due').length,
        overdue: leads.filter((l) => l.overdue).length,
        booked: leads.filter((l) => l.status === 'booked').length,
      },
      businesses: usageById(ids).map((r) => ({ ...r, planName: planOf(r.businessId)?.name ?? null, agents: agentsOf(r.businessId), ...overviewDetails(r.businessId, leads) })),
    }
  }

  // Same shape as the API's business card details (overview, 21 Dec 2026).
  function overviewDetails(businessId, allLeads) {
    const b = business(businessId)
    const leads = allLeads.filter((l) => l.businessId === businessId)
    const today = todayFor(businessId)
    const next = leads
      .filter((l) => l.status !== 'closed' && l.dueDate && l.dueDate >= today)
      .sort((x, y) => x.dueDate.localeCompare(y.dueDate))[0]
    const events = db.activity
      .filter((a) => a.businessId === businessId && a.entityType === 'lead' && ['lead.created', 'lead.assigned', 'lead.status_changed'].includes(a.action))
      .sort((x, y) => y.createdAt.localeCompare(x.createdAt))
      .slice(0, 5)
    return {
      timeZone: b.timeZone,
      hours: b.hours ?? {},
      callbackInbox: b.callbackInbox ?? null,
      leadCounts: {
        new: leads.filter((l) => l.status === 'new').length,
        followUpDue: leads.filter((l) => l.status === 'follow_up_due').length,
        overdue: leads.filter((l) => l.overdue).length,
        booked: leads.filter((l) => l.status === 'booked').length,
        open: leads.filter((l) => !['booked', 'closed'].includes(l.status)).length,
      },
      upcoming: next ? { leadId: next.id, contactName: next.contact.name, title: next.nextAction ?? next.request, dueDate: next.dueDate, status: next.status } : null,
      staff: db.memberships.filter((m) => m.businessId === businessId).map((m) => user(m.userId)?.name).filter(Boolean).sort(),
      lastActivityAt: events[0]?.createdAt ?? null,
      activity: events.map((e) => ({
        action: e.action,
        actorName: e.actorId ? (user(e.actorId)?.name ?? null) : null,
        contactName: byId(db.leads, e.entityId)?.contactName ?? null,
        leadId: e.entityId,
        to: e.action === 'lead.status_changed' ? (e.details?.to ?? null) : e.action === 'lead.assigned' ? (e.details?.ownerName ?? null) : null,
        at: e.createdAt,
      })),
    }
  }

  /** null when the business is outside the calls screen (callers answer 404). */
  function appCalls(u, { businessId, page = 1 }) {
    const ids = scope(u, 'calls')
    if (businessId && !ids.includes(businessId)) return null
    const ids2 = businessId ? [businessId] : ids
    const calls = db.voiceCalls.filter((c) => ids2.includes(c.businessId) && c.state === 'ended').sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    const PAGE = 25
    return {
      items: calls.slice((page - 1) * PAGE, page * PAGE).map((c) => {
        const l = c.leadId ? byId(db.leads, c.leadId) : null
        return {
          id: c.id, businessId: c.businessId, businessName: business(c.businessId).name, startedAt: c.startedAt,
          caller: l?.contactName ?? 'Caller left no details', summary: l?.request ?? CALL_OUTCOMES[c.outcome] ?? 'No summary',
          outcome: CALL_OUTCOMES[c.outcome] ?? null, minutes: c.aiSeconds == null ? 0 : Math.round((c.aiSeconds / 60) * 10) / 10,
          leadId: l?.id ?? null, leadRef: l?.ref ?? null,
        }
      }),
      total: calls.length, page, pageSize: PAGE,
      usage: usageById(ids2).map((r) => ({ businessId: r.businessId, businessName: r.businessName, used: r.voiceMinutesUsed, limit: r.voiceMinutesLimit, cycleStart: r.cycleStart, cycleEnd: r.cycleEnd })),
    }
  }

  function appChatWidget(u) {
    const ids = scope(u, 'chat_widget').filter((id) => planOf(id)?.agents.includes('web_chat'))
    const usage = usageById(ids)
    return {
      items: byName(ids).map((b) => {
        const chat = db.channels.find((c) => c.businessId === b.id && c.kind === 'web_chat')
        const form = db.channels.find((c) => c.businessId === b.id && c.kind === 'form')
        const r = usage.find((x) => x.businessId === b.id)
        return {
          businessId: b.id, businessName: b.name, state: chat?.state ?? 'off', greeting: chatGreeting(b.name),
          faqs: liveFaqs(b.id).live?.items ?? [],
          fallback: { formState: form?.state ?? 'off', destination: b.fallbackDestination },
          siteKey: chat?.siteKey ?? null, allowedDomains: chat?.allowedDomains ?? [],
          sessionsUsed: r?.chatSessionsUsed ?? 0, sessionsLimit: r?.chatSessionsLimit ?? null, cycleEnd: r?.cycleEnd ?? null,
        }
      }),
    }
  }

  function appBusinesses(u) {
    const ids = scope(u, 'businesses')
    return {
      items: byName(ids).map((b) => ({
        id: b.id, name: b.name, timeZone: b.timeZone, status: tenantOf(b.id).status,
        planCode: subscriptionOf(b.id)?.planCode ?? null, planName: planOf(b.id)?.name ?? null, agents: agentsOf(b.id),
      })),
      plans: LIVE_PLANS.map(({ code, name }) => ({ code, name })),
      requests: requestsOf(u.tenantId).filter((r) => r.kind === 'new_business'),
    }
  }

  function appBusiness(u, id) {
    if (!scope(u, 'businesses').includes(id)) return null
    const b = business(id)
    const { live } = liveFaqs(id)
    return {
      id: b.id, name: b.name, timeZone: b.timeZone, hours: b.hours, callbackInbox: b.callbackInbox, fallbackDestination: b.fallbackDestination,
      planCode: subscriptionOf(id)?.planCode ?? null, planName: planOf(id)?.name ?? null,
      faqLimit: planOf(id)?.allowances?.faqs ?? MAX_FAQS,
      faqs: live,
      requests: requestsOf(u.tenantId, id),
    }
  }

  function appUpdateHours(u, id, input) {
    if (!scope(u, 'businesses').includes(id)) return { error: 'not_found' }
    if (!input.hours && !input.timeZone) return { error: 'invalid', fieldErrors: { hours: ['Change the hours or the time zone.'] } }
    const b = business(id)
    if (input.hours) b.hours = input.hours
    if (input.timeZone) b.timeZone = input.timeZone
    log({ tenantId: b.tenantId, businessId: id, actorId: u.id, action: 'business.updated', entityType: 'business', entityId: id, details: { fields: Object.keys(input) } })
    return {}
  }

  /** Returns { request } or { error: 'not_found' | 'invalid' | 'conflict', ... }. Owners only. */
  function appChangeRequest(u, input) {
    const needs = ['plan_change', 'cancellation'].includes(input.kind) ? 'billing' : 'businesses'
    const reachable = scope(u, needs)
    if (!reachable.length || (input.businessId && !reachable.includes(input.businessId))) return { error: 'not_found' }
    const bad = (field, msg) => ({ error: 'invalid', fieldErrors: { [field]: [msg] } })
    if ((input.kind === 'new_business' || input.kind === 'plan_change') && !LIVE_PLANS.some((p) => p.code === input.details.planCode)) {
      return bad('planCode', 'Choose one of the plans available now.')
    }
    if (input.kind === 'plan_change' && subscriptionOf(input.businessId)?.planCode === input.details.planCode) {
      return bad('planCode', 'This business is already on that plan.')
    }
    if (input.kind === 'faqs') {
      const limit = planOf(input.businessId)?.allowances?.faqs ?? MAX_FAQS
      if (input.details.items.length > limit) return bad('items', `Your plan includes up to ${limit} FAQs.`)
    }
    const waiting = db.changeRequests.some((r) => r.tenantId === u.tenantId && r.kind === input.kind && r.status === 'pending' && r.kind !== 'new_business' && (r.businessId ?? null) === (input.businessId ?? null))
    if (waiting) return { error: 'conflict' }
    const r = { id: newId(), tenantId: u.tenantId, businessId: input.businessId ?? null, kind: input.kind, status: 'pending', details: input.details, requestedBy: u.id, createdAt: nowIso() }
    db.changeRequests.push(r)
    log({ tenantId: u.tenantId, businessId: r.businessId, actorId: u.id, action: 'change_request.created', entityType: 'change_request', entityId: r.id, details: { kind: r.kind } })
    return { request: { id: r.id, kind: r.kind, businessId: r.businessId, status: r.status, details: r.details, createdAt: r.createdAt } }
  }

  function appAgents(u) {
    return {
      items: byName(scope(u, 'agents')).map((b) => ({
        businessId: b.id, businessName: b.name, planName: planOf(b.id)?.name ?? null,
        agents: agentsOf(b.id).map((a) => ({ ...a, guide: AGENT_GUIDES[a.key] })),
      })),
      comingSoon: PLANS.filter((p) => p.comingSoon).map(({ code, name }) => ({ code, name })),
    }
  }

  function appBilling(u) {
    const ids = scope(u, 'billing')
    const t = byId(db.tenants, u.tenantId)
    const usage = usageById(ids)
    return {
      account: { name: t.name, setupFeeReceived: t.setupFeeReceived, invoiceStatus: t.invoiceStatus },
      items: byName(ids).map((b) => {
        const s = subscriptionOf(b.id)
        const p = planOf(b.id)
        const r = usage.find((x) => x.businessId === b.id)
        return {
          businessId: b.id, businessName: b.name, planCode: s.planCode, planName: p?.name ?? null, planVersion: s.planVersion,
          monthlyCents: p?.monthlyCents ?? null, setupCents: p?.setupCents ?? null, activationDate: s.activationDate,
          cycleStart: r?.cycleStart ?? null, cycleEnd: r?.cycleEnd ?? null,
        }
      }),
      plans: LIVE_PLANS.map(({ code, name, monthlyCents, setupCents }) => ({ code, name, monthlyCents, setupCents })),
      requests: requestsOf(u.tenantId).filter((r) => r.kind === 'plan_change' || r.kind === 'cancellation'),
    }
  }

  const teamOf = (tenantId) =>
    db.users
      .filter((x) => x.tenantId === tenantId && x.status !== 'removed')
      .sort((a, b) => b.role.localeCompare(a.role) || a.name.localeCompare(b.name))
      .map((x) => ({ id: x.id, name: x.name, email: x.email, role: x.role, status: x.status, businessIds: memberOf(x) }))

  const appTeam = (u) => ({ members: teamOf(u.tenantId) })

  function appInvite(u, input) {
    if (!input.businessIds.every((id) => scope(u, 'team').includes(id))) return { error: 'not_found' }
    if (userByEmail(input.email)) return { error: 'conflict', fieldErrors: { email: ['Someone already uses this email. Use a different one.'] } }
    const x = { id: newId(), email: input.email.toLowerCase(), name: input.name, role: 'business_staff', tenantId: u.tenantId, status: 'active', notifyEmail: true }
    db.users.push(x)
    for (const businessId of input.businessIds) db.memberships.push({ userId: x.id, businessId })
    log({ tenantId: u.tenantId, actorId: u.id, action: 'team.invited', entityType: 'user', entityId: x.id, details: { businesses: input.businessIds.length } })
    return { member: teamOf(u.tenantId).find((m) => m.id === x.id) }
  }

  function appRemove(u, id) {
    const x = user(id)
    if (!x || x.id === u.id || x.tenantId !== u.tenantId || x.role !== 'business_staff' || x.status === 'removed') return false
    x.status = 'removed'
    db.memberships = db.memberships.filter((m) => m.userId !== id)
    log({ tenantId: u.tenantId, actorId: u.id, action: 'team.removed', entityType: 'user', entityId: id })
    return true
  }

  // The owner's WhatsApp screen (plan Section 12, step 9). The mock has no gateway, so no QR code
  // unless a test puts one in db.waQr[businessId] (an SVG string).
  function appWhatsApp(u) {
    const items = scope(u, 'whatsapp').flatMap((businessId) => {
      const c = db.channels.find((x) => x.businessId === businessId && x.kind === 'whatsapp')
      if (!c) return []
      const svg = c.linkStatus === 'connected' ? null : db.waQr?.[businessId]
      return [{
        businessId, businessName: business(businessId).name, phoneNumber: c.phoneNumber, assistant: c.state,
        linkStatus: c.linkStatus ?? null, linkSeenAt: c.linkSeenAt ?? null, qr: svg ? { svg, at: new Date().toISOString() } : null,
        conversationsUsed: 0, conversationsLimit: c.monthlyLimit,
        newLeads: db.leads.filter((l) => l.businessId === businessId && l.channel === 'whatsapp' && l.status === 'new').length,
      }]
    })
    return { items }
  }
  function appWhatsAppAssistant(u, businessId, assistant) {
    if (!scope(u, 'whatsapp').includes(businessId)) return { status: 404 }
    const c = db.channels.find((x) => x.businessId === businessId && x.kind === 'whatsapp')
    if (!c) return { status: 404 }
    if (c.state === 'off') return { status: 409, message: 'Deskavo has turned WhatsApp off for this business. Contact Deskavo to turn it back on.' }
    const from = c.state
    c.state = assistant
    log({ tenantId: business(businessId).tenantId, businessId, actorId: u.id, action: 'channel.state_changed', entityType: 'channel', entityId: c.id, details: { kind: 'whatsapp', from, to: assistant, by: 'owner' } })
    return { status: 204 }
  }

  const appSettings = (u) => ({ notifyEmail: u.notifyEmail !== false, email: u.email, mfaEnabled: Boolean(u.mfaEnabled) })
  function appUpdateSettings(u, input) {
    u.notifyEmail = input.notifyEmail
    return { notifyEmail: input.notifyEmail }
  }

  // ---------- admin panel (step 4, same shapes as apps/api/src/routes/adminPanel.js) ----------

  const LIVE_CODES = LIVE_PLANS.map((p) => p.code)
  db.plans = db.plans.map((p) => ({ createdAt: p.createdAt ?? '2026-12-01T00:00:00.000Z', ...p }))
  const planVersion = (code, version) => db.plans.find((p) => p.code === code && p.version === version) ?? null
  const latestPlan = (code) =>
    db.plans.filter((p) => p.code === code).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.version.localeCompare(a.version))[0] ?? null
  const nearLimit = (r) =>
    (r.voiceMinutesLimit && r.voiceMinutesUsed >= r.voiceMinutesLimit * USAGE_WARN_RATIO) ||
    (r.chatSessionsLimit && r.chatSessionsUsed >= r.chatSessionsLimit * USAGE_WARN_RATIO)

  /** Same figures as apps/api/src/leadStats.js. */
  function leadFigures() {
    const today = todayIn('America/Toronto', now())
    const monthOf = (l) => todayIn('America/Toronto', new Date(l.createdAt)).slice(0, 7)
    const thisMonth = today.slice(0, 7)
    const lastMonth = addDays(`${thisMonth}-01`, -1).slice(0, 7)
    const month = db.leads.filter((l) => monthOf(l) === thisMonth)
    const before = db.leads.filter((l) => monthOf(l) === lastMonth)
    const booked = (list) => list.filter((l) => l.status === 'booked').length
    const by = (key) => month.reduce((out, l) => ({ ...out, [l[key]]: (out[l[key]] ?? 0) + 1 }), {})
    const open = db.leads.filter((l) => !['booked', 'closed'].includes(l.status))
    const start = addDays(today, -new Date(`${today}T00:00:00Z`).getUTCDay())
    const end = addDays(start, 6)
    return {
      leads: {
        thisMonth: month.length, lastMonth: before.length, bookedThisMonth: booked(month), bookedLastMonth: booked(before),
        open: open.length, overdue: open.filter((l) => isOverdue(l, todayFor(l.businessId))).length,
        byStatus: by('status'), byChannel: by('channel'),
      },
      followUps: {
        today, start,
        items: open.filter((l) => l.dueDate >= start && l.dueDate <= end)
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.createdAt.localeCompare(b.createdAt))
          .slice(0, 100)
          .map((l) => ({ id: l.id, ref: l.ref, contactName: l.contactName, what: l.nextAction || l.request, businessName: business(l.businessId).name, dueDate: l.dueDate })),
      },
    }
  }

  const profile = (u) => {
    const mine = db.leads.filter((l) => l.ownerId === u.id && visible(u).includes(l.businessId))
    return {
      name: u.name, email: u.email, role: u.role, status: u.status ?? 'active', mfaEnabled: Boolean(u.mfaEnabled), notifyEmail: u.notifyEmail !== false,
      createdAt: '2026-12-01T00:00:00.000Z', lastSignInAt: u.lastSignInAt ?? null,
      leads: { owned: mine.length, booked: mine.filter((l) => l.status === 'booked').length },
      activity: db.activity.filter((a) => a.actorId === u.id && (!a.businessId || visible(u).includes(a.businessId)))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id).slice(0, 6)
        .map((a) => ({ id: a.id, action: a.action, level: a.level, details: a.details, createdAt: a.createdAt })),
    }
  }
  const updateProfile = (u, changes) => profile(Object.assign(u, changes))

  /** What the active accounts' plans are worth (the API works it out in revenue.js). */
  function revenueFigures() {
    const day = todayIn('America/Toronto', now())
    const paying = db.tenants.filter((t) => !t.internal && t.status === 'active')
    const planOf = (t) => planByCode(subscriptionOf(db.businesses.find((b) => b.tenantId === t.id)?.id)?.planCode)
    const mrrCents = paying.reduce((n, t) => n + (t.monthlyRateCents ?? 0), 0)
    const [y, m] = day.split('-').map(Number)
    const monday = addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7))
    const points = (starts) => starts.map((start, i) => ({ start, mrrCents: Math.round((mrrCents * (i + 1)) / starts.length), newAccounts: 0 }))
    const plans = [...new Set(paying.map(planOf).filter(Boolean))]
    return {
      currency: 'CAD', basis: 'plan_value', mrrCents, accounts: paying.length, setupFeesThisMonthCents: 0, newThisMonth: 0,
      payingBusinesses: db.businesses.filter((b) => paying.some((t) => t.id === b.tenantId)).length,
      byPlan: plans.map((p) => {
        const on = paying.filter((t) => planOf(t) === p)
        return { planCode: p.code, planName: p.name, accounts: on.length, businesses: db.businesses.filter((b) => on.some((t) => t.id === b.tenantId)).length, mrrCents: on.reduce((n, t) => n + (t.monthlyRateCents ?? 0), 0) }
      }),
      weekly: points(Array.from({ length: 12 }, (_, i) => addDays(monday, (i - 11) * 7))),
      monthly: points(Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(y, m - 12 + i, 1)).toISOString().slice(0, 10))),
    }
  }

  function adminOverview() {
    // Every account, the platform's own included (as the API).
    const count = (status) => db.tenants.filter((t) => t.status === status).length
    const ids = db.businesses.map((b) => b.id)
    return {
      accounts: { active: count('active'), onboarding: count('onboarding'), suspended: count('suspended'), cancelled: count('cancelled') },
      activeBusinesses: ids.filter((id) => tenantOf(id).status === 'active').length,
      usageWarnings: usageRowsFor(ids, 'current').filter(nearLimit).map((r) => ({ ...r, tenantName: tenantOf(r.businessId).name })),
      revenue: revenueFigures(),
      ...leadFigures(),
      failedDeliveries: 0,
      recentWarnings: [...db.activity].filter((a) => a.level !== 'info').sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id).slice(0, 5)
        .map((a) => ({ id: a.id, action: a.action, level: a.level, tenantId: a.tenantId ?? null, businessId: a.businessId ?? null, details: a.details, createdAt: a.createdAt })),
      pendingApprovals: db.changeRequests.filter((r) => r.status === 'pending').length + db.planRequests.filter((r) => r.status === 'pending').length,
    }
  }

  function addPlanChannels(businessId, planCode) {
    for (const kind of (planByCode(planCode)?.agents ?? []).filter((a) => CHANNEL_KINDS.includes(a))) {
      if (!db.channels.some((c) => c.businessId === businessId && c.kind === kind)) {
        db.channels.push({ id: newId(), businessId, kind, state: kind === 'form' ? 'on' : 'off', monthlyLimit: null, siteKey: null, allowedDomains: [], phoneNumber: null })
      }
    }
  }

  /** Returns an error message, or null when done. */
  function changePlan(u, businessId, planCode) {
    if (!LIVE_CODES.includes(planCode)) return 'Choose one of the plans available now.'
    const plan = latestPlan(planCode)
    if (!plan) return 'That plan has no published version.'
    const s = subscriptionOf(businessId)
    if (s.planCode === plan.code && s.planVersion === plan.version) return 'This business is already on that plan.'
    const from = { code: s.planCode, version: s.planVersion }
    const opens = planScreens(plan.code)
    Object.assign(s, { planCode: plan.code, planVersion: plan.version, closedScreens: s.closedScreens.filter((x) => opens.includes(x)) })
    addPlanChannels(businessId, plan.code)
    log({ tenantId: s.tenantId, businessId, actorId: u.id, action: 'subscription.plan_changed', entityType: 'business', entityId: businessId, details: { from: from.code, fromVersion: from.version, to: plan.code, toVersion: plan.version } })
    return null
  }

  function access(tenantId) {
    const t = byId(db.tenants, tenantId)
    if (!t || t.internal) return null
    return {
      tenantId,
      businesses: byName(db.businesses.filter((b) => b.tenantId === tenantId).map((b) => b.id)).map((b) => {
        const s = subscriptionOf(b.id)
        const opens = planScreens(s.planCode)
        return {
          businessId: b.id, name: b.name, planCode: s.planCode, planVersion: s.planVersion, activationDate: s.activationDate,
          closedScreens: s.closedScreens, planName: planVersion(s.planCode, s.planVersion)?.name ?? planByCode(s.planCode)?.name ?? null,
          screens: APP_SCREENS.map((key) => ({
            key, label: APP_SCREEN_LABELS[key], inPlan: opens.includes(key),
            closable: CLOSABLE_SCREENS.includes(key) && opens.includes(key), open: opens.includes(key) && !s.closedScreens.includes(key),
          })),
          agents: agentsOf(b.id),
        }
      }),
      owners: db.users.filter((x) => x.tenantId === tenantId && x.role === 'owner' && x.status !== 'removed').sort((a, b) => a.name.localeCompare(b.name))
        .map((x) => ({ id: x.id, name: x.name, email: x.email, status: x.status, mfaEnabled: Boolean(x.mfaEnabled) })),
      plans: LIVE_CODES.map(latestPlan).filter(Boolean).map((p) => ({ code: p.code, version: p.version, name: p.name })),
    }
  }

  /** Returns { view } or { error: 'not_found' | 'invalid', field, message }. */
  function updateSubscription(u, businessId, input) {
    const s = subscriptionOf(businessId)
    if (!s) return { error: 'not_found' }
    if (input.planCode !== undefined && input.planCode !== s.planCode) {
      const problem = changePlan(u, businessId, input.planCode)
      if (problem) return { error: 'invalid', field: 'planCode', message: problem }
    }
    if (input.closedScreens !== undefined) {
      const opens = planScreens(s.planCode)
      const closed = [...new Set(input.closedScreens)]
      if (closed.some((x) => !CLOSABLE_SCREENS.includes(x) || !opens.includes(x))) {
        return { error: 'invalid', field: 'closedScreens', message: 'Only Calls, Chat widget, Agents and Usage can be closed, and only when the plan opens them.' }
      }
      const before = s.closedScreens
      if (closed.length !== before.length || closed.some((x) => !before.includes(x))) {
        s.closedScreens = closed
        log({ tenantId: s.tenantId, businessId, actorId: u.id, action: 'subscription.screens_changed', entityType: 'business', entityId: businessId, details: { closed: closed.filter((x) => !before.includes(x)), opened: before.filter((x) => !closed.includes(x)) } })
      }
    }
    return { view: access(s.tenantId) }
  }

  function billingStatus(u, tenantId, input) {
    const t = byId(db.tenants, tenantId)
    if (!t || t.internal) return null
    if (input.setupFeeReceived !== undefined) t.setupFeeReceived = input.setupFeeReceived
    if (input.invoiceStatus !== undefined) t.invoiceStatus = input.invoiceStatus
    log({ tenantId, actorId: u.id, action: 'billing.updated', entityType: 'tenant', entityId: tenantId, level: input.invoiceStatus === 'overdue' ? 'warning' : 'info', details: input })
    return { setupFeeReceived: Boolean(t.setupFeeReceived), invoiceStatus: t.invoiceStatus }
  }

  const requestView = (r) => ({
    id: r.id, kind: r.kind, status: r.status, details: r.details, createdAt: r.createdAt, tenantId: r.tenantId,
    tenantName: byId(db.tenants, r.tenantId)?.name ?? null, businessId: r.businessId ?? null, businessName: r.businessId ? business(r.businessId)?.name ?? null : null,
    requestedBy: user(r.requestedBy)?.name ?? null, decidedBy: r.decidedBy ? user(r.decidedBy)?.name ?? null : null,
    decidedAt: r.decidedAt ?? null, decisionNote: r.decisionNote ?? null,
  })

  function listRequests(status = 'pending') {
    const items = db.changeRequests.filter((r) => (status === 'all' ? true : status === 'pending' ? r.status === 'pending' : r.status !== 'pending'))
    const asc = status === 'pending'
    items.sort((a, b) => (a.status === 'pending') === (b.status === 'pending') ? (asc ? 1 : -1) * a.createdAt.localeCompare(b.createdAt) : a.status === 'pending' ? -1 : 1)
    return { items: items.slice(0, 200).map(requestView) }
  }

  /** Returns an error message, or null when done. */
  function applyRequest(u, r) {
    const base = { tenantId: r.tenantId, businessId: r.businessId, actorId: u.id, entityType: 'business', entityId: r.businessId }
    if (r.kind === 'routing') {
      Object.assign(business(r.businessId), { callbackInbox: r.details.callbackInbox, fallbackDestination: r.details.fallbackDestination })
      log({ ...base, action: 'routing.changed', details: { fields: ['callbackInbox', 'fallbackDestination'], requestId: r.id } })
      return null
    }
    if (r.kind === 'faqs') {
      publishFaqs(u, r.businessId, { approverName: u.name, items: r.details.items })
      return null
    }
    if (r.kind === 'plan_change') return changePlan(u, r.businessId, r.details.planCode)
    if (r.kind === 'activation') return activate(u, r)
    if (r.kind === 'cancellation') {
      const changed = db.channels.filter((c) => c.businessId === r.businessId && c.state !== 'off')
      for (const c of changed) c.state = 'off'
      log({ ...base, action: 'business.cancelled', level: 'warning', details: { channelsChanged: changed.length, requestId: r.id } })
      return null
    }
    if (!LIVE_CODES.includes(r.details.planCode)) return 'That plan is no longer available. Reject the request and agree another plan.'
    const plan = latestPlan(r.details.planCode)
    const t = byId(db.tenants, r.tenantId)
    const businessId = newId()
    db.businesses.push({ id: businessId, tenantId: t.id, name: r.details.name, timeZone: r.details.timeZone, hours: {}, callbackInbox: null, fallbackDestination: null })
    db.subscriptions.push({ businessId, tenantId: t.id, planCode: plan.code, planVersion: plan.version, activationDate: todayIn(r.details.timeZone, now()), billingDay: t.billingDay, closedScreens: [] })
    addPlanChannels(businessId, plan.code)
    r.businessId = businessId
    log({ tenantId: t.id, businessId, actorId: u.id, action: 'business.created', entityType: 'business', entityId: businessId, details: { planCode: plan.code, planVersion: plan.version, requestId: r.id } })
    return null
  }

  /** Returns { request } or { error: 'not_found' | 'conflict' | 'invalid', message }. */
  function decideRequest(u, id, { decision, note }) {
    const r = byId(db.changeRequests, id)
    if (!r) return { error: 'not_found' }
    if (r.status !== 'pending') return { error: 'conflict' }
    if (decision === 'approve') {
      const problem = applyRequest(u, r)
      if (problem) return { error: 'invalid', message: problem }
    }
    Object.assign(r, { status: decision === 'approve' ? 'approved' : 'rejected', decidedBy: u.id, decidedAt: nowIso(), decisionNote: note || null })
    log({ tenantId: r.tenantId, businessId: r.businessId, actorId: u.id, action: `change_request.${r.status}`, entityType: 'change_request', entityId: r.id, details: { kind: r.kind } })
    return { request: requestView(r) }
  }

  // ---------- plan requests and activation (step 6), as apps/api/src/routes/planRequests.js ----------

  db.planRequests ??= []
  let planRequestSeq = 0
  const planRequestView = (r) => ({
    id: r.id, ref: r.ref, planCode: r.planCode, name: r.name, email: r.email, phone: r.phone ?? null, businessName: r.businessName,
    timeZone: r.timeZone, note: r.note ?? null, status: r.status, createdAt: r.createdAt, tenantId: r.tenantId ?? null,
    decidedBy: r.decidedBy ? user(r.decidedBy)?.name ?? null : null, decidedAt: r.decidedAt ?? null, decisionNote: r.decisionNote ?? null,
  })

  function createPlanRequest(input) {
    const byKey = db.planRequests.find((r) => r.idempotencyKey === input.idempotencyKey)
    if (byKey) return { status: 200, body: { reference: byKey.ref } }
    const since = now().getTime() - DAY
    const duplicate = db.planRequests.find((r) => r.email === input.email && r.planCode === input.planCode && r.status === 'pending' && Date.parse(r.createdAt) >= since)
    if (duplicate) return { status: 200, body: { reference: duplicate.ref } }
    const r = {
      id: newId(), ref: `PR-${String(++planRequestSeq).padStart(6, '0')}`, planCode: input.planCode, name: input.name, email: input.email,
      phone: input.phone ?? null, businessName: input.businessName, timeZone: input.timeZone, note: input.note ?? null,
      status: 'pending', idempotencyKey: input.idempotencyKey, createdAt: nowIso(),
    }
    db.planRequests.push(r)
    log({ action: 'plan_request.created', entityType: 'plan_request', entityId: r.id, details: { planCode: r.planCode, ref: r.ref } })
    return { status: 201, body: { reference: r.ref } }
  }

  function listPlanRequests(status = 'pending') {
    const items = db.planRequests.filter((r) => (status === 'all' ? true : status === 'pending' ? r.status === 'pending' : r.status !== 'pending'))
    const asc = status === 'pending'
    items.sort((a, b) => (a.status === 'pending') === (b.status === 'pending') ? (asc ? 1 : -1) * a.createdAt.localeCompare(b.createdAt) : a.status === 'pending' ? -1 : 1)
    return { items: items.slice(0, 200).map(planRequestView) }
  }

  /** Returns { request } or { error: 'not_found' | 'conflict' | 'invalid', field, message }. */
  function decidePlanRequest(u, id, input) {
    const r = byId(db.planRequests, id)
    if (!r) return { error: 'not_found' }
    if (r.status !== 'pending') return { error: 'conflict' }
    if (input.decision === 'reject') {
      Object.assign(r, { status: 'rejected', decidedBy: u.id, decidedAt: nowIso(), decisionNote: input.note || null })
      log({ actorId: u.id, action: 'plan_request.rejected', entityType: 'plan_request', entityId: id, details: { planCode: r.planCode, ref: r.ref } })
      return { request: planRequestView(r) }
    }
    if (userByEmail(input.ownerEmail)) return { error: 'invalid', field: 'ownerEmail', message: 'Someone already uses this email. Use a different one.' }
    const plan = LIVE_CODES.includes(input.planCode) ? latestPlan(input.planCode) : null
    if (!plan) return { error: 'invalid', field: 'planCode', message: 'Choose one of the plans available now.' }
    const today = todayIn(input.timeZone, now())
    const t = {
      id: newId(), name: input.businessName, status: 'onboarding', planCode: plan.code, planVersion: plan.version,
      setupFeeCents: plan.setupCents ?? 0, monthlyRateCents: plan.monthlyCents ?? 0, allowances: {}, privateException: false,
      activationDate: today, billingDay: input.billingDay,
    }
    db.tenants.push(t)
    const businessId = newId()
    db.businesses.push({ id: businessId, tenantId: t.id, name: input.businessName, timeZone: input.timeZone, hours: {}, callbackInbox: null, fallbackDestination: null })
    db.subscriptions.push({ businessId, tenantId: t.id, planCode: plan.code, planVersion: plan.version, activationDate: today, billingDay: input.billingDay, closedScreens: [] })
    for (const kind of (planByCode(plan.code)?.agents ?? []).filter((a) => CHANNEL_KINDS.includes(a))) {
      db.channels.push({ id: newId(), businessId, kind, state: 'off', monthlyLimit: null, siteKey: null, allowedDomains: [], phoneNumber: null })
    }
    const owner = { id: newId(), email: input.ownerEmail, name: input.ownerName, role: 'owner', status: 'active', tenantId: t.id, mfaEnabled: false, notifyEmail: true }
    db.users.push(owner)
    Object.assign(r, { status: 'approved', decidedBy: u.id, decidedAt: nowIso(), decisionNote: input.note || null, tenantId: t.id })
    log({ tenantId: t.id, actorId: u.id, action: 'plan_request.approved', entityType: 'plan_request', entityId: id, details: { planCode: plan.code, ref: r.ref } })
    log({ tenantId: t.id, actorId: u.id, action: 'tenant.created', entityType: 'tenant', entityId: t.id, details: { planCode: plan.code, planVersion: plan.version } })
    log({ tenantId: t.id, actorId: u.id, action: 'user.created', entityType: 'user', entityId: owner.id, details: { role: 'owner' } })
    return { request: planRequestView(r) }
  }

  const onboardingTenant = (u) => {
    const t = byId(db.tenants, u.tenantId)
    return t?.status === 'onboarding' ? t : null
  }
  const pendingActivation = (tenantId) => db.changeRequests.find((r) => r.tenantId === tenantId && r.kind === 'activation' && r.status === 'pending') ?? null

  function appSetup(u) {
    const t = onboardingTenant(u)
    if (!t) return null
    return {
      accountName: t.name,
      submittedAt: pendingActivation(t.id)?.createdAt ?? null,
      businesses: byName(db.businesses.filter((b) => b.tenantId === t.id).map((b) => b.id)).map((b) => {
        const plan = planByCode(subscriptionOf(b.id).planCode)
        return {
          id: b.id, name: b.name, timeZone: b.timeZone, hours: b.hours, callbackInbox: b.callbackInbox, fallbackDestination: b.fallbackDestination,
          planCode: plan?.code ?? null, planName: plan?.name ?? null, faqLimit: plan?.allowances?.faqs ?? MAX_FAQS,
        }
      }),
    }
  }

  /** Returns { request } or { error: 'not_found' | 'conflict' | 'invalid', field, message }. */
  function submitActivation(u, input) {
    const t = onboardingTenant(u)
    if (!t) return { error: 'not_found' }
    const ids = db.businesses.filter((b) => b.tenantId === t.id).map((b) => b.id)
    const sent = input.businesses.map((b) => b.businessId)
    if (sent.some((id) => !ids.includes(id))) return { error: 'not_found' }
    if (ids.some((id) => !sent.includes(id))) return { error: 'invalid', field: 'businesses', message: 'Set up every business before you submit.' }
    for (const b of input.businesses) {
      const limit = planByCode(subscriptionOf(b.businessId).planCode)?.allowances?.faqs ?? MAX_FAQS
      if (b.faqs.length > limit) return { error: 'invalid', field: 'faqs', message: `Your plan includes up to ${limit} FAQs.` }
    }
    if (pendingActivation(t.id)) return { error: 'conflict' }
    for (const b of input.businesses) {
      Object.assign(business(b.businessId), { timeZone: b.timeZone, hours: b.hours, callbackInbox: b.callbackInbox, fallbackDestination: b.fallbackDestination })
    }
    const r = {
      id: newId(), tenantId: t.id, businessId: null, kind: 'activation', status: 'pending', requestedBy: u.id, createdAt: nowIso(),
      details: { businesses: input.businesses.map((b) => ({ businessId: b.businessId, faqs: b.faqs })) },
    }
    db.changeRequests.push(r)
    log({ tenantId: t.id, actorId: u.id, action: 'change_request.created', entityType: 'change_request', entityId: r.id, details: { kind: 'activation' } })
    return { request: { id: r.id, kind: 'activation', status: 'pending', createdAt: r.createdAt } }
  }

  /** Approving an activation: FAQs go live, the plan's channels switch on, the account becomes active. */
  function activate(u, r) {
    const t = byId(db.tenants, r.tenantId)
    if (t?.status !== 'onboarding') return 'This account is no longer setting up. Reject the request.'
    for (const { businessId, faqs } of r.details.businesses) {
      if (!business(businessId)) continue
      publishFaqs(u, businessId, { approverName: u.name, items: faqs })
      subscriptionOf(businessId).activationDate = todayFor(businessId)
      for (const c of db.channels.filter((x) => x.businessId === businessId && x.state === 'off')) {
        c.state = 'on'
        log({ tenantId: t.id, businessId, actorId: u.id, action: 'channel.state_changed', entityType: 'channel', entityId: c.id, details: { kind: c.kind, from: 'off', to: 'on' } })
      }
    }
    const first = r.details.businesses[0]?.businessId
    Object.assign(t, { status: 'active', activationDate: first ? todayFor(first) : t.activationDate })
    log({ tenantId: t.id, actorId: u.id, action: 'tenant.activated', entityType: 'tenant', entityId: t.id, details: { from: 'onboarding', to: 'active', requestId: r.id } })
    return null
  }

  const listPlans = () => ({
    items: PLANS.map((p) => ({
      code: p.code, name: p.name, comingSoon: Boolean(p.comingSoon), agents: p.agents,
      versions: db.plans.filter((v) => v.code === p.code).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.version.localeCompare(a.version))
        .map((v) => ({ ...v, businesses: db.subscriptions.filter((s) => s.planCode === v.code && s.planVersion === v.version).length })),
    })),
  })

  function createPlanVersion(u, code, input) {
    const plan = planByCode(code)
    if (!plan) return null
    const month = todayIn('America/Toronto', now()).slice(0, 7)
    const taken = db.plans.filter((p) => p.code === code)
    let n = taken.length + 1
    while (taken.some((p) => p.version === `${month}-v${n}`)) n += 1
    const version = `${month}-v${n}`
    db.plans.push({ code, version, name: plan.name, monthlyCents: input.monthlyCents, setupCents: input.setupCents, limitsText: input.limitsText, allowances: input.allowances, createdAt: nowIso() })
    log({ actorId: u.id, action: 'plan.version_created', entityType: 'plan', details: { code, version, monthlyCents: input.monthlyCents, setupCents: input.setupCents } })
    return listPlans().items.find((p) => p.code === code)
  }

  const ROLE_ORDER = ['admin', 'lead_staff', 'owner', 'business_staff']
  const userView = (x) => ({
    id: x.id, name: x.name, email: x.email, role: x.role, status: x.status, tenantId: x.tenantId ?? null,
    tenantName: x.tenantId ? byId(db.tenants, x.tenantId)?.name ?? null : null, mfaEnabled: Boolean(x.mfaEnabled), lastSignInAt: x.lastSignInAt ?? null,
  })

  function listUsers({ q, role } = {}) {
    const needle = q?.toLowerCase()
    const items = db.users
      .filter((x) => x.status !== 'removed' && (!role || x.role === role))
      .map(userView)
      .filter((x) => !needle || [x.name, x.email, x.tenantName].some((v) => v?.toLowerCase().includes(needle)))
      .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || (a.tenantName ?? '').localeCompare(b.tenantName ?? '') || a.name.localeCompare(b.name))
    return { items }
  }

  const joinPulse = (userId) => {
    for (const b of db.businesses.filter((x) => internal(x.id))) if (!isMember(userId, b.id)) db.memberships.push({ userId, businessId: b.id })
  }

  /** Returns { user } or { error: 'invalid' | 'conflict', fieldErrors }. */
  function createUser(u, input) {
    const tenantId = input.role === 'owner' ? input.tenantId : null
    if (tenantId) {
      const t = byId(db.tenants, tenantId)
      if (!t || t.internal) return { error: 'invalid', fieldErrors: { tenantId: ['Choose a subscriber account.'] } }
      if (t.status === 'cancelled') return { error: 'invalid', fieldErrors: { tenantId: ['This account is cancelled.'] } }
    }
    if (userByEmail(input.email)) return { error: 'conflict', fieldErrors: { email: ['Someone already uses this email. Use a different one.'] } }
    const x = { id: newId(), email: input.email.toLowerCase(), name: input.name, role: input.role, tenantId, status: 'active', notifyEmail: true, mfaEnabled: false }
    db.users.push(x)
    if (x.role === 'lead_staff') joinPulse(x.id)
    log({ tenantId, actorId: u.id, action: 'user.created', entityType: 'user', entityId: x.id, details: { role: x.role } })
    return { user: userView(x) }
  }

  const ROLE_GROUPS = [['admin', 'lead_staff'], ['owner', 'business_staff']]
  /** Returns { user } or { error: 'not_found' | 'invalid', field, message }. */
  function updateUser(u, id, input) {
    if (id === u.id) return { error: 'invalid', field: input.role ? 'role' : 'status', message: 'Ask another admin to change your own account.' }
    const x = user(id)
    if (!x || x.status === 'removed') return { error: 'not_found' }
    if (input.role && input.role !== x.role) {
      if (!ROLE_GROUPS.some((g) => g.includes(x.role) && g.includes(input.role))) {
        return { error: 'invalid', field: 'role', message: 'Move people between admin and lead staff, or between owner and business staff.' }
      }
      const from = x.role
      x.role = input.role
      if (x.role === 'lead_staff') joinPulse(x.id)
      if (x.role === 'business_staff') {
        for (const b of db.businesses.filter((b) => b.tenantId === x.tenantId)) if (!isMember(x.id, b.id)) db.memberships.push({ userId: x.id, businessId: b.id })
      }
      log({ tenantId: x.tenantId ?? null, actorId: u.id, action: 'user.role_changed', entityType: 'user', entityId: id, details: { from, to: x.role } })
    }
    if (input.status && input.status !== x.status) {
      x.status = input.status
      log({ tenantId: x.tenantId ?? null, actorId: u.id, action: x.status === 'suspended' ? 'user.suspended' : 'user.activated', entityType: 'user', entityId: id, level: x.status === 'suspended' ? 'warning' : 'info' })
    }
    return { user: userView(x) }
  }

  /** Returns { user } or { error: 'not_found' | 'invalid', message }. */
  function resetMfa(u, id) {
    if (id === u.id) return { error: 'invalid', message: 'Ask another admin to reset your own two-step sign-in.' }
    const x = user(id)
    if (!x || x.status === 'removed') return { error: 'not_found' }
    x.mfaEnabled = false
    log({ tenantId: x.tenantId ?? null, actorId: u.id, action: 'user.mfa_reset', entityType: 'user', entityId: id, level: 'warning' })
    return { user: userView(x) }
  }

  function enableMfa(u) {
    u.mfaEnabled = true
    log({ tenantId: u.tenantId ?? null, actorId: u.id, action: 'user.mfa_enabled', entityType: 'user', entityId: u.id })
  }

  // ---------- chat widget ----------

  const chatChannel = (siteKey) => db.channels.find((c) => c.kind === 'web_chat' && c.siteKey === siteKey) ?? null

  function widgetConfig(siteKey) {
    const c = chatChannel(siteKey)
    if (!c) return null
    const b = business(c.businessId)
    return { businessName: b.name, greeting: chatGreeting(b.name), state: c.state }
  }

  function chat({ siteKey, sessionId, message }) {
    const c = chatChannel(siteKey)
    if (!c) return null
    const used = chatSessions.get(sessionId) ?? 0
    if (c.state !== 'on') return { reply: null, repliesLeft: 0, state: 'fallback' }
    if (used >= CHAT_REPLIES_PER_SESSION) return { reply: null, repliesLeft: 0, state: 'handoff' }
    const answer = matchFaq(message, liveFaqs(c.businessId).live?.items)
    if (!answer) return { reply: null, repliesLeft: CHAT_REPLIES_PER_SESSION - used, state: 'handoff' }
    chatSessions.set(sessionId, used + 1)
    return { reply: answer, repliesLeft: CHAT_REPLIES_PER_SESSION - used - 1, state: 'ok' }
  }

  return {
    db, userByEmail, scope, me, members,
    listLeads, exportLeads, getLead, findLead, patchLead, createManualLead, listNotes, addNote, history,
    createInquiry, usage, usageCsv,
    staffTenant, listTenants, getTenant, createTenant, changeTenantStatus, updateBusiness, liveFaqs, publishFaqs, updateChannel, addWhatsApp, whatsAppNumbers, listActivity,
    widgetConfig, chat,
    appOverview, appCalls, appChatWidget, appBusinesses, appBusiness, appUpdateHours, appChangeRequest,
    appAgents, appBilling, appTeam, appInvite, appRemove, appSettings, appUpdateSettings, appWhatsApp, appWhatsAppAssistant,
    profile, updateProfile, adminOverview, access, updateSubscription, billingStatus, listRequests, decideRequest, listPlans, createPlanVersion,
    listUsers, createUser, updateUser, resetMfa, enableMfa,
    createPlanRequest, listPlanRequests, decidePlanRequest, appSetup, submitActivation,
  }
}
