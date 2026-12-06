// In-memory stand-in for the API's data layer, built from the same synthetic seed as the
// database. Dev-only: used by the MSW handlers so screens can be built before apps/api exists.
// It follows the rules in docs/api.md (business scope, 404 not 403, versions, idempotency).
import { buildSeed } from '@pulse/db/seed-data'
import {
  CHAT_REPLIES_PER_SESSION,
  LEAD_CHANNEL_LABELS,
  LEAD_STATUS_LABELS,
  USAGE_WARN_RATIO,
  cycleFor,
  dueDateProblem,
  isOverdue,
  nextBusinessDay,
  previousCycle,
  toCsv,
  todayIn,
} from '@pulse/shared'

const DAY = 86_400_000
// Spec 10: the assistant never answers prices or availability; those go to a person.
const NEVER_ANSWER = /\b(price|prices|cost|costs|how much|fee|fees|availab\w*|free on|open slot)\b/i
const STOP_WORDS = new Set(['what', 'your', 'have', 'does', 'with', 'about', 'there', 'when', 'where', 'which', 'that', 'this', 'from', 'they', 'will', 'would', 'could', 'should', 'anything'])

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

  /** Businesses the user may see: all for admins, memberships for staff. */
  function scope(u) {
    if (u.role === 'admin') return db.businesses.map((b) => b.id)
    return db.memberships.filter((m) => m.userId === u.id).map((m) => m.businessId)
  }
  const inScope = (u, businessId) => scope(u).includes(businessId)

  function me(u) {
    const ids = scope(u)
    const tenant = u.role === 'admin' ? null : tenantOf(ids[0])
    return {
      user: { id: u.id, name: u.name, email: u.email, role: u.role },
      tenant: tenant ? { id: tenant.id, name: tenant.name, status: tenant.status } : null,
      businesses: ids.map((id) => business(id)).map((b) => ({ id: b.id, name: b.name, timeZone: b.timeZone })),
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
      businessId: input.businessId, channel: 'manual', contactName: input.name,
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
      (l) => l.businessId === businessId && l.channel === 'web_form' && contactMatch(l) && l.request === input.request && Date.parse(l.createdAt) >= since,
    )
    if (duplicate) {
      const body = { leadId: duplicate.id, reference: duplicate.ref }
      inquiryKeys.set(input.idempotencyKey, body)
      return { status: 200, body }
    }

    const request = input.businessName ? `${input.request}\n\nBusiness: ${input.businessName}` : input.request
    const l = insertLead({
      businessId, channel: 'web_form', contactName: input.name, contactEmail: input.email ?? null,
      contactPhone: input.phone ?? null, request: request.slice(0, 1000), dueDate: nextBusinessDay(todayFor(businessId)),
      idempotencyKey: input.idempotencyKey,
      nextAction: input.package ? `Discuss package: ${input.package}` : 'Reply to inquiry',
    })
    const body = { leadId: l.id, reference: l.ref }
    inquiryKeys.set(input.idempotencyKey, body)
    return { status: 201, body }
  }

  // ---------- usage ----------

  function usage(u, query) {
    const ids = query.businessId ? scope(u).filter((id) => id === query.businessId) : scope(u)
    let cycle = null
    const rows = ids.map((businessId) => {
      const t = tenantOf(businessId)
      const today = todayFor(businessId)
      const c =
        query.cycle === 'current' ? cycleFor(today, t.billingDay)
          : query.cycle === 'previous' ? previousCycle(today, t.billingDay)
            : cycleFor(query.cycle, t.billingDay)
      cycle ??= c
      const inCycle = db.usageEvents.filter((e) => {
        const day = e.occurredAt.slice(0, 10)
        return e.businessId === businessId && day >= c.start && day <= c.end
      })
      const sum = (kind) => Math.round(inCycle.filter((e) => e.kind === kind).reduce((n, e) => n + Number(e.quantity), 0) * 100) / 100
      return {
        businessId,
        businessName: business(businessId).name,
        cycleStart: c.start,
        cycleEnd: c.end,
        voiceMinutesUsed: sum('voice_minutes'),
        voiceMinutesLimit: t.allowances.voiceMinutes ?? null,
        chatSessionsUsed: sum('chat_session'),
        chatSessionsLimit: t.allowances.chatSessions ?? null,
        channels: db.channels.filter((ch) => ch.businessId === businessId).map((ch) => ({ kind: ch.kind, state: ch.state })),
      }
    })
    return { cycle: cycle ?? cycleFor(todayIn('America/Toronto', now()), 1), rows }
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
    }
    log({ tenantId: t.id, actorId: u.id, action: 'tenant.created', entityType: 'tenant', entityId: t.id, details: { planCode: t.planCode } })
    return tenantView(t)
  }

  const NEXT_STATUS = { activate: 'active', suspend: 'suspended', cancel: 'cancelled' }
  function changeTenantStatus(u, id, { action, reason }) {
    const t = byId(db.tenants, id)
    if (!t) return { error: 'not_found' }
    const to = NEXT_STATUS[action]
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

  function listActivity({ level, tenantId, page = 1, pageSize = 50 } = {}) {
    const items = db.activity
      .filter((a) => (!level || a.level === level) && (!tenantId || a.tenantId === tenantId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id)
    return { items: items.slice((page - 1) * pageSize, page * pageSize).map(activityView), total: items.length, page, pageSize }
  }

  // ---------- chat widget ----------

  const chatChannel = (siteKey) => db.channels.find((c) => c.kind === 'web_chat' && c.siteKey === siteKey) ?? null

  function widgetConfig(siteKey) {
    const c = chatChannel(siteKey)
    if (!c) return null
    const b = business(c.businessId)
    return { businessName: b.name, greeting: `Hi! I'm the AI assistant for ${b.name}. I can answer common questions.`, state: c.state }
  }

  function chat({ siteKey, sessionId, message }) {
    const c = chatChannel(siteKey)
    if (!c) return null
    const used = chatSessions.get(sessionId) ?? 0
    if (c.state !== 'on') return { reply: null, repliesLeft: 0, state: 'fallback' }
    if (used >= CHAT_REPLIES_PER_SESSION) return { reply: null, repliesLeft: 0, state: 'handoff' }
    if (NEVER_ANSWER.test(message)) return { reply: null, repliesLeft: CHAT_REPLIES_PER_SESSION - used, state: 'handoff' }
    const words = message.toLowerCase().split(/\W+/).filter((w) => w.length > 3 && !STOP_WORDS.has(w))
    const faq = liveFaqs(c.businessId).live?.items.find((f) => words.some((w) => f.question.toLowerCase().includes(w)))
    if (!faq) return { reply: null, repliesLeft: CHAT_REPLIES_PER_SESSION - used, state: 'handoff' }
    chatSessions.set(sessionId, used + 1)
    return { reply: faq.answer, repliesLeft: CHAT_REPLIES_PER_SESSION - used - 1, state: 'ok' }
  }

  return {
    db, userByEmail, scope, me, members,
    listLeads, exportLeads, getLead, findLead, patchLead, createManualLead, listNotes, addNote, history,
    createInquiry, usage, usageCsv,
    staffTenant, listTenants, getTenant, createTenant, changeTenantStatus, updateBusiness, liveFaqs, publishFaqs, updateChannel, listActivity,
    widgetConfig, chat,
  }
}
