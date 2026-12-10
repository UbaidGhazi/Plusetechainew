// Synthetic data only (spec 14): no real people, numbers or businesses.
// Deterministic: the same `now` always gives the same rows. Dates are relative to `now`
// so there are always overdue leads and a current billing cycle with usage in it.
// Pure JS with no Node imports, so the web mock API can use exactly the same data.
import { PLANS, addDays, cycleFor, previousCycle, todayIn } from '@pulse/shared'

const TZ = 'America/Toronto'

/** Stable, valid v4-shaped UUIDs: uid('t', 1) -> '00000074-0000-4000-8000-000000000001'. */
const uid = (ns, n) =>
  `${[...ns].map((c) => c.charCodeAt(0).toString(16)).join('').padStart(8, '0').slice(-8)}-0000-4000-8000-${n
    .toString(16)
    .padStart(12, '0')}`

export const IDS = {
  tenants: { pulse: uid('t', 1), harbour: uid('t', 2), maple: uid('t', 3) },
  businesses: { pulse: uid('b', 1), harbourA: uid('b', 2), harbourB: uid('b', 3), maple: uid('b', 4) },
  users: {
    admin: uid('u', 1),
    pulseSales: uid('u', 2),
    harbourA: uid('u', 3),
    harbourBoth: uid('u', 4),
    harbourB: uid('u', 5),
    maple: uid('u', 6),
    mapleSuspended: uid('u', 7),
  },
}

/**
 * Dev and test sign-in only (the API's dev auth provider and the browser mock API).
 * Every seeded user signs in with this password; the listed users must also enter a
 * 6-digit code made from totpSecret (any authenticator app, or apps/api/src/auth/totp.js).
 * These are synthetic demo values, not secrets: the API refuses the dev provider in production.
 */
export const DEV_AUTH = Object.freeze({
  password: 'demo',
  totpSecret: 'JBSWY3DPEHPK3PXP',
  // Admins and lead staff must use MFA; Omar (an owner) has chosen to.
  mfaEmails: Object.freeze(['admin@pulse.test', 'sales@pulse.test', 'both@harbour.test']),
})

// Small seeded PRNG (mulberry32) so "random" data is repeatable.
function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const WEEKDAYS = { open: '09:00', close: '17:00' }
const HOURS = { mon: WEEKDAYS, tue: WEEKDAYS, wed: WEEKDAYS, thu: WEEKDAYS, fri: WEEKDAYS, sat: null, sun: null }

const FIRST = ['Alex', 'Jordan', 'Sam', 'Taylor', 'Riley', 'Casey', 'Morgan', 'Jamie', 'Avery', 'Quinn', 'Rowan', 'Skyler']
const LAST = ['Fern', 'Brook', 'Stone', 'Vale', 'Reed', 'Lane', 'Hart', 'Wells', 'Frost', 'Marsh', 'Glen', 'Hale']
const REQUESTS = [
  'Asked for a callback about pricing for next month.',
  'Wants to book an appointment this week.',
  'Requested more information about services in their area.',
  'Called after hours; asked for someone to follow up.',
  'Asked whether a weekend appointment is possible.',
  'Wants a quote and asked what details are needed.',
  'Following up on an earlier conversation.',
  'Asked about availability and next steps.',
]
const NEXT_ACTIONS = [
  'Call back to confirm details',
  'Send information pack by email',
  'Confirm appointment time',
  'Check availability with the team',
  'Follow up after quote',
]
const NOTES = [
  'Left a voicemail; will try again tomorrow.',
  'Spoke briefly; prefers email.',
  'Customer asked to be called after 3 pm.',
  'Sent the requested information.',
  'Confirmed contact details.',
]
const STATUS_MIX = ['new', 'new', 'assigned', 'assigned', 'follow_up_due', 'follow_up_due', 'follow_up_due', 'booked', 'closed']

function iso(date) {
  return new Date(date).toISOString()
}

export function buildSeed({ now = new Date() } = {}) {
  const today = todayIn(TZ, now)
  const random = rng(20261206)
  const pick = (list) => list[Math.floor(random() * list.length)]
  const int = (min, max) => min + Math.floor(random() * (max - min + 1))
  const hoursAgo = (h) => iso(now.getTime() - h * 3600_000)

  const { tenants: T, businesses: B, users: U } = IDS

  const plans = PLANS.map((p) => ({
    code: p.code,
    version: p.version,
    name: p.name,
    monthlyCents: p.monthlyCents,
    setupCents: p.setupCents,
    limitsText: p.limitsText,
    allowances: p.allowances,
  }))
  const planVersion = PLANS[0].version

  const tenants = [
    {
      id: T.pulse, name: 'Pulse Tech AI', status: 'active', planCode: 'website_lead_desk', planVersion,
      setupFeeCents: 0, monthlyRateCents: 0, allowances: {}, privateException: true, internal: true,
      setupFeeReceived: true, invoiceStatus: 'not_sent',
      activationDate: '2026-11-01', billingDay: 1,
    },
    {
      id: T.harbour, name: 'Harbour Group', status: 'active', planCode: 'ai_receptionist', planVersion,
      setupFeeCents: 14900, monthlyRateCents: 7900, allowances: { voiceMinutes: 100 }, privateException: false,
      setupFeeReceived: true, invoiceStatus: 'paid',
      activationDate: '2026-11-01', billingDay: 1,
    },
    {
      id: T.maple, name: 'Maple Grove Realty', status: 'active', planCode: 'website_lead_desk', planVersion,
      setupFeeCents: 19900, monthlyRateCents: 6900, allowances: { chatSessions: 200 }, privateException: false,
      setupFeeReceived: true, invoiceStatus: 'sent',
      activationDate: '2026-10-15', billingDay: 15,
    },
  ]
  const tenantById = Object.fromEntries(tenants.map((t) => [t.id, t]))
  for (const t of tenants) t.internal ??= false

  const businesses = [
    { id: B.pulse, tenantId: T.pulse, name: 'Pulse Tech AI Sales', callbackInbox: 'sales@pulse.test', fallbackDestination: 'sales@pulse.test' },
    { id: B.harbourA, tenantId: T.harbour, name: 'Harbour Business A', callbackInbox: 'a.callbacks@harbour.test', fallbackDestination: 'Voicemail box A' },
    { id: B.harbourB, tenantId: T.harbour, name: 'Harbour Business B', callbackInbox: 'b.callbacks@harbour.test', fallbackDestination: 'Voicemail box B' },
    { id: B.maple, tenantId: T.maple, name: 'Maple Grove Realty', callbackInbox: 'leads@maplegrove.test', fallbackDestination: 'leads@maplegrove.test' },
  ].map((b) => ({ timeZone: TZ, hours: HOURS, ...b }))

  const users = [
    { id: U.admin, email: 'admin@pulse.test', name: 'Ava Admin', role: 'admin', tenantId: null, status: 'active' },
    { id: U.pulseSales, email: 'sales@pulse.test', name: 'Sam Sales', role: 'lead_staff', tenantId: null, status: 'active' },
    { id: U.harbourA, email: 'a@harbour.test', name: 'Hana Lee', role: 'business_staff', tenantId: T.harbour, status: 'active' },
    { id: U.harbourBoth, email: 'both@harbour.test', name: 'Omar Diaz', role: 'owner', tenantId: T.harbour, status: 'active' },
    { id: U.harbourB, email: 'b@harbour.test', name: 'Priya Shah', role: 'business_staff', tenantId: T.harbour, status: 'active' },
    { id: U.maple, email: 'staff@maplegrove.test', name: 'Mia Tran', role: 'owner', tenantId: T.maple, status: 'active' },
    { id: U.mapleSuspended, email: 'leo@maplegrove.test', name: 'Leo Gray', role: 'business_staff', tenantId: T.maple, status: 'suspended' },
  ].map((u) => ({ ...u, mfaEnabled: DEV_AUTH.mfaEmails.includes(u.email) }))
  const userName = Object.fromEntries(users.map((u) => [u.id, u.name]))

  const memberships = [
    [U.pulseSales, B.pulse],
    [U.harbourA, B.harbourA],
    [U.harbourBoth, B.harbourA],
    [U.harbourBoth, B.harbourB],
    [U.harbourB, B.harbourB],
    [U.maple, B.maple],
    [U.mapleSuspended, B.maple],
  ].map(([userId, businessId]) => ({ userId, businessId }))
  const membersOf = (businessId) =>
    memberships.filter((m) => m.businessId === businessId).map((m) => m.userId).filter((u) => u !== U.mapleSuspended)

  const HARBOUR_NUMBER = '+1 555 010 0100' // shared number with a menu (handoff pages 4-6)
  let channelN = 0
  const channel = (businessId, kind, extra = {}) => ({
    id: uid('c', ++channelN), businessId, kind, state: 'on', monthlyLimit: null,
    siteKey: null, allowedDomains: [], phoneNumber: null, ...extra,
  })
  const channels = [
    channel(B.pulse, 'form'),
    channel(B.harbourA, 'voice', { monthlyLimit: 100, phoneNumber: HARBOUR_NUMBER }),
    channel(B.harbourA, 'form'),
    channel(B.harbourB, 'voice', { monthlyLimit: 100, phoneNumber: HARBOUR_NUMBER }),
    channel(B.harbourB, 'form', { state: 'off' }),
    channel(B.maple, 'web_chat', {
      monthlyLimit: 200, siteKey: 'pk_demo_maple_7f3a2c91', allowedDomains: ['maplegrove.test', 'localhost'],
    }),
    channel(B.maple, 'form'),
  ]

  // FAQ sets: Maple has two versions to show versioning; the highest version is live.
  const faqSets = []
  const faqs = []
  const addFaqSet = (businessId, version, approverName, approvedAt, items) => {
    const id = uid('f', faqSets.length + 1)
    faqSets.push({ id, businessId, version, approverName, approvedAt, createdBy: U.admin })
    items.forEach(([question, answer], i) =>
      faqs.push({ id: uid('q', faqs.length + 1), faqSetId: id, position: i + 1, question, answer }),
    )
  }
  const GENERAL = [
    ['What are your hours?', 'We are open Monday to Friday, 9 am to 5 pm.'],
    ['How do I request a callback?', 'Leave your name and number and a team member will call you back.'],
    ['Where are you located?', 'Please ask our team for directions when they call you back.'],
  ]
  addFaqSet(B.harbourA, 1, 'Harbour office manager', hoursAgo(24 * 30), GENERAL)
  addFaqSet(B.harbourB, 1, 'Harbour office manager', hoursAgo(24 * 30), GENERAL)
  addFaqSet(B.maple, 1, 'Maple Grove broker', hoursAgo(24 * 40), GENERAL)
  addFaqSet(B.maple, 2, 'Maple Grove broker', hoursAgo(24 * 5), [
    ...GENERAL,
    ['Can I book a viewing?', 'A team member will contact you to arrange a time. We do not book automatically.'],
    ['Do you help sellers?', 'Yes. Leave your details and a team member will follow up.'],
  ])

  // Leads, notes and their history.
  const leads = []
  const notes = []
  const activity = []
  const log = (entry) => activity.push({ level: 'info', details: {}, actorId: null, ...entry })
  let refN = 1000

  const LEAD_COUNTS = [
    [B.pulse, 8, ['web_form', 'manual']],
    [B.harbourA, 30, ['phone', 'manual']],
    [B.harbourB, 25, ['phone', 'manual']],
    [B.maple, 30, ['web_form', 'chat', 'manual']],
  ]
  for (const [businessId, count, leadChannels] of LEAD_COUNTS) {
    const tenantId = businesses.find((b) => b.id === businessId).tenantId
    const staff = membersOf(businessId)
    for (let i = 0; i < count; i++) {
      refN++
      const id = uid('l', refN)
      const status = i < 4 ? ['follow_up_due', 'assigned', 'new', 'follow_up_due'][i] : pick(STATUS_MIX)
      const done = status === 'booked' || status === 'closed'
      // The first few leads per business are overdue on purpose, so the Overdue tab is never empty.
      const dueOffset = i < 3 ? -int(1, 6) : int(-8, 14)
      const ownerId = status === 'new' ? null : pick(staff)
      const createdHoursAgo = int(2, 24 * 25)
      const first = pick(FIRST)
      const last = pick(LAST)
      const hasEmail = random() < 0.7
      const hasPhone = !hasEmail || random() < 0.6
      const lead = {
        id,
        ref: `PL-${String(refN).padStart(6, '0')}`,
        businessId,
        channel: random() < 0.6 ? leadChannels[0] : pick(leadChannels),
        contactName: `${first} ${last}`,
        contactEmail: hasEmail ? `${first}.${last}${refN}@example.test`.toLowerCase() : null,
        contactPhone: hasPhone ? `+1 555 01${String(refN % 100).padStart(2, '0')} ${String(1000 + i).slice(-4)}` : null,
        request: pick(REQUESTS),
        ownerId,
        status,
        nextAction: done ? null : pick(NEXT_ACTIONS),
        dueDate: done ? (random() < 0.5 ? addDays(today, -int(1, 20)) : null) : addDays(today, dueOffset),
        idempotencyKey: null,
        createdAt: hoursAgo(createdHoursAgo),
        updatedAt: hoursAgo(Math.max(1, createdHoursAgo - int(1, 48))),
        version: 1,
      }
      leads.push(lead)

      log({ tenantId, businessId, action: 'lead.created', entityType: 'lead', entityId: id, details: { channel: lead.channel }, createdAt: lead.createdAt })
      if (ownerId) {
        lead.version++
        log({ tenantId, businessId, actorId: staff[0], action: 'lead.assigned', entityType: 'lead', entityId: id, details: { ownerId, ownerName: userName[ownerId] }, createdAt: hoursAgo(createdHoursAgo - 1) })
      }
      if (status !== 'new' && status !== 'assigned') {
        lead.version++
        log({ tenantId, businessId, actorId: ownerId, action: 'lead.status_changed', entityType: 'lead', entityId: id, details: { from: 'assigned', to: status }, createdAt: lead.updatedAt })
      }
      if (ownerId && random() < 0.5) {
        const n = int(1, 3)
        for (let k = 0; k < n; k++) {
          notes.push({ id: uid('n', notes.length + 1), leadId: id, authorId: ownerId, body: pick(NOTES), createdAt: hoursAgo(Math.max(1, createdHoursAgo - 2 - k * 5)) })
        }
      }
    }
  }

  // Usage: current and previous cycle per metered business. Sizes chosen to show the
  // 80% warning (Harbour A, Maple) and a capped past cycle (Maple).
  // Calls the phone receptionist handled for Harbour (the Calls screen). The caller's details live
  // on the lead; the call keeps only times, minutes and the outcome. Deterministic: no random().
  const voiceCalls = []
  for (const businessId of [B.harbourA, B.harbourB]) {
    const voice = channels.find((c) => c.businessId === businessId && c.kind === 'voice')
    const phoneLeads = leads.filter((l) => l.businessId === businessId && l.channel === 'phone').slice(0, 8)
    phoneLeads.forEach((l, i) => {
      const seconds = 75 + ((i * 53) % 220)
      const end = new Date(l.createdAt).getTime()
      voiceCalls.push({
        id: `seed-call-${voiceCalls.length + 1}`, phoneNumber: HARBOUR_NUMBER.replace(/\D/g, ''), tenantId: T.harbour,
        businessId, channelId: voice.id, state: 'ended', outcome: 'callback', leadId: l.id, aiSeconds: seconds,
        aiStartedAt: iso(end - seconds * 1000), aiEndedAt: iso(end), startedAt: iso(end - seconds * 1000 - 20_000), endedAt: iso(end),
      })
    })
  }
  voiceCalls.push({
    id: `seed-call-${voiceCalls.length + 1}`, phoneNumber: HARBOUR_NUMBER.replace(/\D/g, ''), tenantId: T.harbour,
    businessId: B.harbourB, channelId: channels.find((c) => c.businessId === B.harbourB && c.kind === 'voice').id,
    state: 'ended', outcome: 'voicemail', leadId: null, aiSeconds: null, aiStartedAt: null, aiEndedAt: null,
    startedAt: hoursAgo(20), endedAt: hoursAgo(19.95),
  })

  // One request Harbour's owner has sent and Pulse has not answered yet.
  const changeRequests = [
    {
      id: uid('r', 1), tenantId: T.harbour, businessId: B.harbourB, kind: 'routing', status: 'pending',
      details: { callbackInbox: 'b.team@harbour.test', fallbackDestination: 'Voicemail box B' },
      requestedBy: U.harbourBoth, createdAt: hoursAgo(26),
    },
  ]

  const usageEvents = []
  const addUsage = (businessId, channelKind, kind, total, chunk, cycle, label) => {
    const end = cycle.end < today ? cycle.end : today
    const days = Math.max(1, (Date.parse(end) - Date.parse(cycle.start)) / 86_400_000)
    let used = 0
    let n = 0
    while (used < total) {
      const quantity = Math.min(chunk, total - used)
      used += quantity
      n++
      const day = addDays(cycle.start, Math.floor(random() * days))
      usageEvents.push({
        id: uid('e', usageEvents.length + 1),
        businessId, channelKind, kind, quantity,
        occurredAt: `${day}T${String(9 + (n % 8)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}:00.000Z`,
        providerEventId: `sim-${label}-${n}`,
        sessionId: kind === 'voice_minutes' ? null : `sess-${label}-${Math.ceil(n / (kind === 'ai_reply' ? 3 : 1))}`,
      })
    }
  }
  const harbourDay = tenantById[T.harbour].billingDay
  const mapleDay = tenantById[T.maple].billingDay
  addUsage(B.harbourA, 'voice', 'voice_minutes', 84, 3.5, cycleFor(today, harbourDay), 'ha-cur')
  addUsage(B.harbourA, 'voice', 'voice_minutes', 97, 4, previousCycle(today, harbourDay), 'ha-prev')
  addUsage(B.harbourB, 'voice', 'voice_minutes', 41, 3, cycleFor(today, harbourDay), 'hb-cur')
  addUsage(B.harbourB, 'voice', 'voice_minutes', 66, 3, previousCycle(today, harbourDay), 'hb-prev')
  addUsage(B.maple, 'web_chat', 'chat_session', 165, 1, cycleFor(today, mapleDay), 'mg-cur')
  addUsage(B.maple, 'web_chat', 'ai_reply', 420, 1, cycleFor(today, mapleDay), 'mg-cur-r')
  addUsage(B.maple, 'web_chat', 'chat_session', 200, 1, previousCycle(today, mapleDay), 'mg-prev')

  // Admin activity: warnings, fallbacks, changes, activations, failed deliveries and retries.
  log({ tenantId: T.harbour, action: 'tenant.activated', entityType: 'tenant', entityId: T.harbour, actorId: U.admin, createdAt: hoursAgo(24 * 35) })
  log({ tenantId: T.maple, action: 'tenant.activated', entityType: 'tenant', entityId: T.maple, actorId: U.admin, createdAt: hoursAgo(24 * 52) })
  log({ tenantId: T.harbour, businessId: B.harbourB, action: 'channel.state_changed', entityType: 'channel', entityId: channels[4].id, actorId: U.admin, level: 'warning', details: { kind: 'form', from: 'on', to: 'off' }, createdAt: hoursAgo(30) })
  log({ tenantId: T.harbour, businessId: B.harbourA, action: 'usage.warning', entityType: 'business', entityId: B.harbourA, level: 'warning', details: { kind: 'voice_minutes', used: 84, limit: 100, cycleStart: cycleFor(today, harbourDay).start, cycleEnd: cycleFor(today, harbourDay).end }, createdAt: hoursAgo(5) })
  log({ tenantId: T.maple, businessId: B.maple, action: 'usage.warning', entityType: 'business', entityId: B.maple, level: 'warning', details: { kind: 'chat_session', used: 160, limit: 200, cycleStart: cycleFor(today, mapleDay).start, cycleEnd: cycleFor(today, mapleDay).end }, createdAt: hoursAgo(9) })
  log({ tenantId: T.harbour, businessId: B.harbourA, action: 'voice.fallback', entityType: 'business', entityId: B.harbourA, level: 'warning', details: { reason: 'provider_timeout', to: 'voicemail' }, createdAt: hoursAgo(12) })
  log({ tenantId: T.maple, businessId: B.maple, action: 'notification.failed', entityType: 'lead', entityId: leads.find((l) => l.businessId === B.maple && l.ownerId).id, level: 'error', details: { channel: 'email', attempt: 1, willRetry: true }, createdAt: hoursAgo(3) })
  log({ tenantId: T.maple, businessId: B.maple, action: 'notification.retried', entityType: 'lead', entityId: leads.find((l) => l.businessId === B.maple && l.ownerId).id, details: { channel: 'email', attempt: 2, delivered: true }, createdAt: hoursAgo(2.5) })
  log({ tenantId: T.maple, businessId: B.maple, action: 'faq.published', entityType: 'faq_set', entityId: faqSets[3].id, actorId: U.admin, details: { version: 2, items: 5 }, createdAt: faqSets[3].approvedAt })

  activity.sort((a, b) => a.createdAt.localeCompare(b.createdAt))

  // One subscription per subscriber business; Pulse's own business has none.
  const subscriptions = businesses
    .filter((b) => !tenantById[b.tenantId].internal)
    .map((b) => {
      const t = tenantById[b.tenantId]
      return { businessId: b.id, tenantId: t.id, planCode: t.planCode, planVersion: t.planVersion, activationDate: t.activationDate, billingDay: t.billingDay, closedScreens: [] }
    })

  return { today, plans, tenants, businesses, subscriptions, voiceCalls, changeRequests, users, memberships, channels, faqSets, faqs, leads, notes, usageEvents, activity }
}
