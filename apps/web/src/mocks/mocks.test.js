// @vitest-environment node
// Contract tests for the mock API: every response must match the shared schemas, and the
// mock must follow the access rules in docs/api.md.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { setupServer } from 'msw/node'
import { IDS } from '@pulse/db/seed-data'
import {
  activityEntrySchema,
  businessSchema,
  channelSchema,
  chatResponseSchema,
  errorResponseSchema,
  inquiryResponseSchema,
  leadListResponseSchema,
  leadSchema,
  meSchema,
  noteSchema,
  tenantListItemSchema,
  tenantSchema,
  tenantSummarySchema,
  usageResponseSchema,
  widgetConfigSchema,
} from '@pulse/shared'
import { createStore } from './store.js'
import { createHandlers } from './handlers.js'

const NOW = new Date('2026-12-06T15:00:00Z')
let store
const server = setupServer()

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterAll(() => server.close())
beforeEach(() => {
  store = createStore({ now: () => NOW })
  server.resetHandlers(...createHandlers(store))
})

const USERS = {
  admin: 'admin@pulse.test',
  harbourA: 'a@harbour.test',
  harbourBoth: 'both@harbour.test',
  maple: 'staff@maplegrove.test',
  suspended: 'leo@maplegrove.test',
}

async function api(path, { as, method = 'GET', body } = {}) {
  const res = await fetch(`http://localhost/api${path}`, {
    method,
    headers: { ...(as ? { 'x-mock-user': USERS[as] } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const type = res.headers.get('content-type') ?? ''
  const data = type.includes('json') ? await res.json() : await res.text()
  return { status: res.status, data, headers: res.headers }
}

const expectError = (r, status) => {
  expect(r.status).toBe(status)
  errorResponseSchema.parse(r.data)
}

const inquiry = (overrides = {}) => ({
  name: 'Ada Fern', email: 'ada@example.test', request: 'Please call me about the receptionist.',
  consent: true, website: '', idempotencyKey: crypto.randomUUID(), ...overrides,
})

describe('auth and roles', () => {
  it('needs a session for staff endpoints', async () => {
    expectError(await api('/leads'), 401)
    expectError(await api('/me'), 401)
  })

  it('returns the signed-in user and their businesses', async () => {
    const r = await api('/me', { as: 'harbourBoth' })
    const me = meSchema.parse(r.data)
    expect(me.businesses.map((b) => b.id).sort()).toEqual([IDS.businesses.harbourA, IDS.businesses.harbourB].sort())
    expect(me.tenant.name).toBe('Harbour Group')
  })

  it('treats suspended users as signed out and refuses their login', async () => {
    expectError(await api('/me', { as: 'suspended' }), 401)
    const r = await api('/auth/login', { method: 'POST', body: { email: USERS.suspended, password: 'demo' } })
    expectError(r, 403)
    expect(r.data.error.message).toMatch(/suspended/)
  })

  it('gives one generic message for wrong credentials', async () => {
    const wrongPassword = await api('/auth/login', { method: 'POST', body: { email: USERS.maple, password: 'x' } })
    const noSuchUser = await api('/auth/login', { method: 'POST', body: { email: 'nobody@x.test', password: 'demo' } })
    expectError(wrongPassword, 401)
    expect(noSuchUser.data).toEqual(wrongPassword.data)
  })

  it('keeps staff out of admin endpoints', async () => {
    expectError(await api('/admin/tenants', { as: 'maple' }), 403)
    expectError(await api('/admin/activity', { as: 'harbourA' }), 403)
  })
})

describe('inquiries (spec 9)', () => {
  it('creates one lead, and a repeat with the same key creates none', async () => {
    const body = inquiry()
    const before = store.db.leads.length
    const first = await api('/inquiries', { method: 'POST', body })
    expect(first.status).toBe(201)
    inquiryResponseSchema.parse(first.data)
    const again = await api('/inquiries', { method: 'POST', body })
    expect(again.status).toBe(200)
    expect(again.data).toEqual(first.data)
    expect(store.db.leads.length).toBe(before + 1)
  })

  it('treats the same form sent again with a new key as a duplicate', async () => {
    const first = await api('/inquiries', { method: 'POST', body: inquiry() })
    const second = await api('/inquiries', { method: 'POST', body: inquiry() })
    expect(second.status).toBe(200)
    expect(second.data.reference).toBe(first.data.reference)
  })

  it('returns 422 with field errors', async () => {
    const r = await api('/inquiries', { method: 'POST', body: inquiry({ email: '', consent: false }) })
    expectError(r, 422)
    expect(r.data.error.fieldErrors).toMatchObject({
      email: ['Enter an email or phone number.'],
      consent: ['Tick the box so we can contact you.'],
    })
  })

  it('silently drops spam-trap submissions', async () => {
    const before = store.db.leads.length
    const r = await api('/inquiries', { method: 'POST', body: inquiry({ website: 'http://spam.example' }) })
    expect(r.status).toBe(201)
    expect(store.db.leads.length).toBe(before)
  })

  it('lands in the Pulse sales lead list, due tomorrow', async () => {
    const { data } = await api('/inquiries', { method: 'POST', body: inquiry() })
    const lead = leadSchema.parse((await api(`/leads/${data.leadId}`, { as: 'admin' })).data)
    expect(lead.businessId).toBe(IDS.businesses.pulse)
    expect(lead).toMatchObject({ channel: 'web_form', status: 'new', dueDate: '2026-12-07', overdue: false })
  })
})

describe('leads', () => {
  it('lists only the user’s businesses, overdue first, 25 per page', async () => {
    const r = await api('/leads', { as: 'harbourA' })
    const list = leadListResponseSchema.parse(r.data)
    expect(list.pageSize).toBe(25)
    expect(list.total).toBe(30)
    expect(new Set(list.items.map((l) => l.businessId))).toEqual(new Set([IDS.businesses.harbourA]))
    const firstNotOverdue = list.items.findIndex((l) => !l.overdue)
    expect(list.items.slice(firstNotOverdue).some((l) => l.overdue)).toBe(false)
    expect(list.counts.overdue).toBeGreaterThan(0)
  })

  it('filters by tab, status, owner and search', async () => {
    const overdue = leadListResponseSchema.parse((await api('/leads?tab=overdue', { as: 'harbourBoth' })).data)
    expect(overdue.items.every((l) => l.overdue)).toBe(true)
    expect(overdue.total).toBe(overdue.counts.overdue)

    const booked = (await api('/leads?status=booked&pageSize=100', { as: 'admin' })).data
    expect(booked.items.every((l) => l.status === 'booked')).toBe(true)

    const mine = (await api('/leads?tab=mine&pageSize=100', { as: 'harbourBoth' })).data
    expect(mine.items.every((l) => l.ownerId === IDS.users.harbourBoth)).toBe(true)

    const target = store.db.leads.find((l) => l.businessId === IDS.businesses.maple)
    const search = (await api(`/leads?q=${encodeURIComponent(target.ref)}`, { as: 'maple' })).data
    expect(search.items.map((l) => l.id)).toEqual([target.id])
  })

  it('returns 404 for another business’s lead, including its notes and history (test 7)', async () => {
    const other = store.db.leads.find((l) => l.businessId === IDS.businesses.harbourB)
    for (const path of [`/leads/${other.id}`, `/leads/${other.id}/notes`, `/leads/${other.id}/history`]) {
      expectError(await api(path, { as: 'harbourA' }), 404)
    }
    expectError(await api(`/leads/${other.id}`, { method: 'PATCH', as: 'maple', body: { version: 1, status: 'closed' } }), 404)
    expect((await api(`/leads/${other.id}`, { as: 'harbourBoth' })).status).toBe(200)
  })

  it('updates with a version and rejects stale edits with 409', async () => {
    const l = store.db.leads.find((x) => x.businessId === IDS.businesses.maple && x.status === 'new')
    const loaded = l.version // what the editor loaded; the store object changes after the update
    const ok = await api(`/leads/${l.id}`, { method: 'PATCH', as: 'maple', body: { version: loaded, ownerId: IDS.users.maple, status: 'assigned' } })
    expect(ok.status).toBe(200)
    const updated = leadSchema.parse(ok.data)
    expect(updated.version).toBe(loaded + 1)
    expect(updated.ownerName).toBe('Mia Tran')

    const stale = await api(`/leads/${l.id}`, { method: 'PATCH', as: 'maple', body: { version: loaded, status: 'closed' } })
    expectError(stale, 409)
    expect(leadSchema.parse(stale.data.error.current).version).toBe(updated.version)

    const actions = (await api(`/leads/${l.id}/history`, { as: 'maple' })).data.map((h) => activityEntrySchema.parse(h).action)
    expect(actions).toEqual(expect.arrayContaining(['lead.created', 'lead.assigned', 'notification.sent', 'lead.status_changed']))
  })

  it('enforces the due-date rule and owner membership on update', async () => {
    const l = store.db.leads.find((x) => x.businessId === IDS.businesses.harbourA && x.status === 'assigned')
    const noDue = await api(`/leads/${l.id}`, { method: 'PATCH', as: 'harbourA', body: { version: l.version, dueDate: null } })
    expectError(noDue, 422)
    expect(noDue.data.error.fieldErrors.dueDate[0]).toMatch(/due date/)

    const outsider = await api(`/leads/${l.id}`, { method: 'PATCH', as: 'harbourA', body: { version: l.version, ownerId: IDS.users.maple } })
    expectError(outsider, 422)

    const booked = await api(`/leads/${l.id}`, { method: 'PATCH', as: 'harbourA', body: { version: l.version, status: 'booked', dueDate: null } })
    expect(booked.status).toBe(200)
  })

  it('logs contact corrections by field name only', async () => {
    const l = store.db.leads.find((x) => x.businessId === IDS.businesses.harbourA)
    await api(`/leads/${l.id}`, { method: 'PATCH', as: 'harbourA', body: { version: l.version, contact: { phone: '+1 555 010 9999' } } })
    const history = (await api(`/leads/${l.id}/history`, { as: 'harbourA' })).data
    const correction = history.find((h) => h.action === 'lead.corrected')
    expect(correction.details).toEqual({ fields: ['contactPhone'] })
    expect(JSON.stringify(history)).not.toContain('555 010 9999')
  })

  it('creates manual leads only in the user’s businesses', async () => {
    const body = { businessId: IDS.businesses.harbourA, name: 'Walk In', phone: '+1 555 010 4444', request: 'Came to the office', dueDate: '2026-12-08' }
    const ok = await api('/leads', { method: 'POST', as: 'harbourA', body })
    expect(ok.status).toBe(201)
    expect(leadSchema.parse(ok.data).channel).toBe('manual')
    expectError(await api('/leads', { method: 'POST', as: 'harbourA', body: { ...body, businessId: IDS.businesses.harbourB } }), 404)
  })

  it('adds and lists notes', async () => {
    const l = store.db.leads.find((x) => x.businessId === IDS.businesses.maple)
    const add = await api(`/leads/${l.id}/notes`, { method: 'POST', as: 'maple', body: { body: 'Called, no answer.' } })
    expect(add.status).toBe(201)
    noteSchema.parse(add.data)
    const notes = (await api(`/leads/${l.id}/notes`, { as: 'maple' })).data
    expect(notes.at(-1)).toMatchObject({ body: 'Called, no answer.', author: { name: 'Mia Tran' } })
    expectError(await api(`/leads/${l.id}/notes`, { method: 'POST', as: 'maple', body: { body: '' } }), 422)
  })

  it('exports only permitted leads as CSV', async () => {
    const r = await api('/leads/export', { as: 'harbourA' })
    expect(r.headers.get('content-type')).toMatch(/text\/csv/)
    const lines = r.data.trim().split('\r\n')
    expect(lines[0]).toMatch(/^"Reference","Business"/)
    expect(lines).toHaveLength(31)
    expect(lines.slice(1).every((line) => line.includes('"Harbour Business A"'))).toBe(true)
  })
})

describe('tenant and usage', () => {
  it('shows staff their tenant without billing fields', async () => {
    const r = await api('/tenant', { as: 'harbourA' })
    const t = tenantSummarySchema.strict().parse(r.data)
    expect(t.businesses.map((b) => b.name)).toEqual(['Harbour Business A'])
  })

  it('returns usage per business for the current cycle, with no rollover', async () => {
    const r = usageResponseSchema.parse((await api('/usage', { as: 'harbourBoth' })).data)
    expect(r.cycle).toEqual({ start: '2026-12-01', end: '2026-12-31' })
    const a = r.rows.find((x) => x.businessId === IDS.businesses.harbourA)
    expect(a).toMatchObject({ voiceMinutesUsed: 84, voiceMinutesLimit: 100 })

    const prev = usageResponseSchema.parse((await api('/usage?cycle=previous', { as: 'harbourBoth' })).data)
    expect(prev.cycle).toEqual({ start: '2026-11-01', end: '2026-11-30' })
    expect(prev.rows.find((x) => x.businessId === IDS.businesses.harbourA).voiceMinutesUsed).toBe(97)
  })

  it('exports usage as CSV and hides other businesses', async () => {
    const r = await api('/usage?format=csv', { as: 'maple' })
    expect(r.data).toMatch(/"Maple Grove Realty","2026-11-15","2026-12-14","0","","165","200"/)
    expectError(await api(`/usage?businessId=${IDS.businesses.harbourA}`, { as: 'maple' }), 404)
  })
})

describe('admin', () => {
  it('lists tenants with usage warnings', async () => {
    const list = (await api('/admin/tenants', { as: 'admin' })).data.map((t) => tenantListItemSchema.parse(t))
    expect(list.find((t) => t.name === 'Harbour Group').usageWarning).toBe(true)
    expect(list.find((t) => t.name === 'Pulse Tech AI').usageWarning).toBe(false)
  })

  it('creates a tenant and suspends it, switching channels to fallback', async () => {
    const created = await api('/admin/tenants', {
      method: 'POST', as: 'admin',
      body: {
        name: 'New Co', planCode: 'ai_receptionist', planVersion: '2026-12-v1', setupFeeCents: 14900, monthlyRateCents: 7900,
        allowances: { voiceMinutes: 200 }, activationDate: '2026-12-10', businesses: [{ name: 'New Co', timeZone: 'America/Toronto' }],
      },
    })
    expect(created.status).toBe(201)
    const t = tenantSchema.parse(created.data)
    const suspended = tenantSchema.parse((await api(`/admin/tenants/${t.id}/status`, { method: 'POST', as: 'admin', body: { action: 'suspend' } })).data)
    expect(suspended.status).toBe('suspended')
    expect(suspended.businesses[0].channels.every((c) => c.state === 'fallback')).toBe(true)
    expectError(await api(`/admin/tenants/${t.id}/status`, { method: 'POST', as: 'admin', body: { action: 'suspend' } }), 409)
  })

  it('switches one channel without touching the others (test 8)', async () => {
    const voice = store.db.channels.find((c) => c.businessId === IDS.businesses.harbourA && c.kind === 'voice')
    const r = await api(`/admin/channels/${voice.id}`, { method: 'PATCH', as: 'admin', body: { state: 'off' } })
    expect(channelSchema.parse(r.data).state).toBe('off')
    expect(store.db.channels.find((c) => c.businessId === IDS.businesses.harbourA && c.kind === 'form').state).toBe('on')
    const activity = (await api('/admin/activity?level=warning', { as: 'admin' })).data
    expect(activity.items[0]).toMatchObject({ action: 'channel.state_changed', details: { from: 'on', to: 'off' } })
  })

  it('edits profile and routing, and publishes a new FAQ version', async () => {
    const id = IDS.businesses.maple
    businessSchema.parse((await api(`/admin/businesses/${id}`, { method: 'PATCH', as: 'admin', body: { timeZone: 'America/Vancouver' } })).data)
    expectError(await api(`/admin/businesses/${id}`, { method: 'PATCH', as: 'admin', body: { timeZone: 'Nowhere/Land' } }), 422)
    const routed = businessSchema.parse((await api(`/admin/businesses/${id}/routing`, { method: 'PATCH', as: 'admin', body: { callbackInbox: 'NEW@maplegrove.test', fallbackDestination: 'Front desk' } })).data)
    expect(routed.callbackInbox).toBe('new@maplegrove.test')

    const published = await api(`/admin/businesses/${id}/faqs`, { method: 'PUT', as: 'admin', body: { approverName: 'Broker', items: [{ question: 'Hours?', answer: '9 to 5.' }] } })
    expect(published.status).toBe(201)
    expect(published.data.version).toBe(3)
    const faqs = (await api(`/admin/businesses/${id}/faqs`, { as: 'admin' })).data
    expect(faqs.live.version).toBe(3)
    expect(faqs.versions.map((v) => v.version)).toEqual([3, 2, 1])
  })
})

describe('chat widget', () => {
  it('serves config by site key and 404s unknown keys', async () => {
    widgetConfigSchema.parse((await api('/widget/config?siteKey=pk_demo_maple_7f3a2c91')).data)
    expectError(await api('/widget/config?siteKey=pk_unknown_key'), 404)
  })

  it('answers from FAQs, hands off unknown questions, and stops after 10 replies', async () => {
    const sessionId = crypto.randomUUID()
    const ask = (message) => api('/chat', { method: 'POST', body: { siteKey: 'pk_demo_maple_7f3a2c91', sessionId, message } })
    const first = chatResponseSchema.parse((await ask('What are your hours?')).data)
    expect(first).toMatchObject({ state: 'ok', repliesLeft: 9 })
    expect((await ask('What is the price of a house?')).data.state).toBe('handoff')
    expect((await ask('Is anything available on Saturday?')).data.state).toBe('handoff')
    for (let i = 0; i < 9; i++) await ask('What are your hours?')
    expect((await ask('What are your hours?')).data).toEqual({ reply: null, repliesLeft: 0, state: 'handoff' })
  })
})
