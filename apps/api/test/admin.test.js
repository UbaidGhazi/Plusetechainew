import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createDb, migrate, seed, IDS, DEV_AUTH } from '@pulse/db'
import {
  PLANS_VERSION,
  activityListResponseSchema,
  tenantListItemSchema,
  tenantSchema,
  usageResponseSchema,
} from '@pulse/shared'
import { buildApp } from '../src/app.js'
import { totp } from '../src/auth/totp.js'
import { usageRows } from '../src/usage.js'

// Section 7 "done when": acceptance tests 8 (one channel off leaves the rest and the leads alone,
// logged as a warning) and 9 (usage and lead exports hold only permitted rows, correct totals),
// plus no rollover, cycle reset at the business's own midnight, and the admin rules.

let db
let app
const B = IDS.businesses
const T = IDS.tenants

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  app = buildApp({ db, autoDeliver: false, authRateLimit: { max: 1000, timeWindow: '1 minute' } })
  await app.ready()
}, 60_000)
afterAll(async () => {
  await app?.close()
  await db?.close()
})

const sessions = {}
async function as(email, { fresh = false } = {}) {
  if (sessions[email] && !fresh) return sessions[email]
  let res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: DEV_AUTH.password } })
  if (res.json().mfaRequired) {
    const challenge = res.cookies.find((c) => c.name === 'pulse_mfa').value
    res = await app.inject({ method: 'POST', url: '/api/auth/mfa', payload: { code: totp(DEV_AUTH.totpSecret) }, headers: { cookie: `pulse_mfa=${challenge}` } })
  }
  const cookie = `pulse_session=${res.cookies.find((c) => c.name === 'pulse_session').value}`
  const csrf = (await app.inject({ method: 'GET', url: '/api/auth/csrf', headers: { cookie } })).json().token
  sessions[email] = { cookie, csrf }
  return sessions[email]
}
async function call(email, method, url, body) {
  const s = await as(email)
  return app.inject({ method, url, payload: body, headers: { cookie: s.cookie, ...(method === 'GET' ? {} : { 'x-csrf-token': s.csrf }) } })
}
const get = (email, url) => call(email, 'GET', url)
const HANA = 'a@harbour.test'
const ADMIN = 'admin@pulse.test'
/** Rows of quoted CSV cells (every cell is quoted by toCsv; "" is an escaped quote). */
function parseCsv(text) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') (cell += '"'), i++
      else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') row.push(cell), (cell = '')
    else if (ch === '\n') row.push(cell), rows.push(row), (row = []), (cell = '')
    else if (ch !== '\r') cell += ch
  }
  return rows
}
const one = async (sql, params) => (await db.query(sql, params)).rows[0]

let tenantSeq = 0
async function createTenant(overrides = {}) {
  tenantSeq += 1
  const res = await call(ADMIN, 'POST', '/api/admin/tenants', {
    name: `Test Account ${tenantSeq}`,
    planCode: 'phone_web_lead_desk',
    planVersion: PLANS_VERSION,
    setupFeeCents: 29900,
    monthlyRateCents: 9900,
    allowances: { voiceMinutes: 100, chatSessions: 50 },
    activationDate: '2026-11-01',
    billingDay: 1,
    businesses: [{ name: `Test Business ${tenantSeq}`, timeZone: 'America/Toronto' }],
    ...overrides,
  })
  expect(res.statusCode, res.body).toBe(201)
  return tenantSchema.parse(res.json())
}
const addEvent = (businessId, kind, quantity, occurredAt) =>
  db.query(
    `insert into usage_events (business_id, channel_kind, kind, quantity, occurred_at) values ($1, $2, $3, $4, $5)`,
    [businessId, kind === 'voice_minutes' ? 'voice' : 'web_chat', kind, quantity, occurredAt],
  )

describe('who may use the admin API', () => {
  const routes = [
    ['GET', '/api/admin/tenants'],
    ['POST', '/api/admin/tenants'],
    ['GET', `/api/admin/tenants/${T.harbour}`],
    ['POST', `/api/admin/tenants/${T.harbour}/status`],
    ['PATCH', `/api/admin/businesses/${B.harbourA}`],
    ['GET', `/api/admin/businesses/${B.harbourA}/faqs`],
    ['PUT', `/api/admin/businesses/${B.harbourA}/faqs`],
    ['PATCH', `/api/admin/businesses/${B.harbourA}/routing`],
    ['PATCH', `/api/admin/channels/${IDS.businesses.harbourA}`],
    ['GET', '/api/admin/activity'],
  ]
  it.each(routes)('staff get 403 from %s %s', async (method, url) => {
    expect((await call(HANA, method, url, {})).statusCode).toBe(403)
  })
  it.each(routes)('visitors get 401 from %s %s', async (method, url) => {
    expect((await app.inject({ method, url, payload: {} })).statusCode).toBe(401)
  })
})

describe('GET /api/usage', () => {
  it("staff see only their own business, with totals that match the stored events", async () => {
    const res = await get(HANA, '/api/usage')
    expect(res.statusCode).toBe(200)
    const body = usageResponseSchema.parse(res.json())
    expect(body.rows.map((r) => r.businessId)).toEqual([B.harbourA])
    const row = body.rows[0]
    const expected = await one(
      `select coalesce(sum(quantity) filter (where kind = 'voice_minutes'), 0)::float as voice
         from usage_events e join businesses b on b.id = e.business_id
        where e.business_id = $1 and (e.occurred_at at time zone b.time_zone)::date between $2 and $3`,
      [B.harbourA, row.cycleStart, row.cycleEnd],
    )
    expect(row.voiceMinutesUsed).toBe(Math.round(expected.voice * 100) / 100)
    expect(row.voiceMinutesLimit).toBe(100) // Harbour's allowance
    expect(row.chatSessionsLimit).toBeNull() // not in Harbour's package
  })

  it('answers 404 for a business outside the user, and admins may pick any', async () => {
    expect((await get(HANA, `/api/usage?businessId=${B.harbourB}`)).statusCode).toBe(404)
    const all = usageResponseSchema.parse((await get(ADMIN, '/api/usage')).json())
    expect(all.rows.length).toBeGreaterThanOrEqual(4)
    const maple = usageResponseSchema.parse((await get(ADMIN, `/api/usage?businessId=${B.maple}`)).json())
    expect(maple.rows.map((r) => r.businessId)).toEqual([B.maple])
    expect(maple.cycle.start.endsWith('-15')).toBe(true) // Maple bills on the 15th
  })

  it('rejects a cycle that is not current, previous or a date', async () => {
    expect((await get(HANA, '/api/usage?cycle=last-week')).statusCode).toBe(400)
  })
})

describe('acceptance 9: exports hold only permitted rows and correct totals', () => {
  it('usage CSV for staff has their business only, with the same totals as the screen', async () => {
    const json = usageResponseSchema.parse((await get(HANA, '/api/usage')).json())
    const res = await get(HANA, '/api/usage?format=csv')
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toContain('text/csv')
    expect(res.headers['content-disposition']).toContain(`usage-${json.cycle.start}.csv`)
    const [header, ...rows] = parseCsv(res.body)
    expect(header).toEqual(['Business', 'Cycle start', 'Cycle end', 'Voice minutes used', 'Voice minutes limit', 'Chat sessions used', 'Chat sessions limit', 'WhatsApp conversations used', 'WhatsApp conversations limit'])
    expect(rows).toHaveLength(1)
    expect(rows[0][0]).toBe('Harbour Business A')
    expect(Number(rows[0][3])).toBe(json.rows[0].voiceMinutesUsed)
    expect(res.body).not.toContain('Harbour Business B')
    expect(res.body).not.toContain('Maple Grove')
  })

  it("lead CSV for staff has every one of their leads and nobody else's", async () => {
    const res = await get(HANA, '/api/leads/export')
    const [, ...rows] = parseCsv(res.body)
    const { n } = await one('select count(*)::int as n from leads where business_id = $1', [B.harbourA])
    expect(rows).toHaveLength(n)
    expect(new Set(rows.map((r) => r[1]))).toEqual(new Set(['Harbour Business A']))
  })
})

describe('billing cycles', () => {
  it('does not roll unused allowance over into the next cycle', async () => {
    const tenant = await createTenant()
    const businessId = tenant.businesses[0].id
    // November: 10 of 100 minutes used. December: 30.
    await addEvent(businessId, 'voice_minutes', 10, '2026-11-10T15:00:00Z')
    await addEvent(businessId, 'voice_minutes', 30, '2026-12-05T15:00:00Z')
    const now = new Date('2026-12-10T15:00:00Z')
    const [current] = await usageRows(db, { businessIds: [businessId], cycle: 'current', now })
    expect(current).toMatchObject({ cycleStart: '2026-12-01', cycleEnd: '2026-12-31', voiceMinutesUsed: 30, voiceMinutesLimit: 100 })
    const [previous] = await usageRows(db, { businessIds: [businessId], cycle: 'previous', now })
    expect(previous).toMatchObject({ cycleStart: '2026-11-01', cycleEnd: '2026-11-30', voiceMinutesUsed: 10, voiceMinutesLimit: 100 })
  })

  it("resets at midnight in the business's own time zone, not UTC", async () => {
    const tenant = await createTenant({ businesses: [{ name: 'West Coast Shop', timeZone: 'America/Vancouver' }] })
    const businessId = tenant.businesses[0].id
    // 2026-12-01 05:00 UTC is still November 30 in Vancouver (21:00): it belongs to November.
    await addEvent(businessId, 'chat_session', 1, '2026-12-01T05:00:00Z')
    // 2026-12-01 08:30 UTC is 00:30 on December 1 in Vancouver: the new cycle.
    await addEvent(businessId, 'chat_session', 1, '2026-12-01T08:30:00Z')
    await addEvent(businessId, 'chat_session', 1, '2026-12-01T08:31:00Z')
    const now = new Date('2026-12-02T20:00:00Z')
    const [current] = await usageRows(db, { businessIds: [businessId], cycle: 'current', now })
    const [previous] = await usageRows(db, { businessIds: [businessId], cycle: 'previous', now })
    expect(current.chatSessionsUsed).toBe(2)
    expect(previous.chatSessionsUsed).toBe(1)
  })

  it("follows the tenant's billing day", async () => {
    const tenant = await createTenant({ billingDay: 15 })
    const [row] = await usageRows(db, { businessIds: [tenant.businesses[0].id], cycle: '2026-12-14', now: new Date('2026-12-20T12:00:00Z') })
    expect(row).toMatchObject({ cycleStart: '2026-11-15', cycleEnd: '2026-12-14' })
  })
})

describe('tenants', () => {
  it('creates a tenant with a web form channel per business and logs it', async () => {
    const tenant = await createTenant({ businesses: [{ name: 'North Office', timeZone: 'America/Toronto' }, { name: 'South Office', timeZone: 'America/Toronto' }] })
    expect(tenant.status).toBe('active')
    expect(tenant.businesses).toHaveLength(2)
    for (const b of tenant.businesses) expect(b.channels.map((c) => [c.kind, c.state])).toEqual([['form', 'on']])
    const log = await one(`select action, actor_id from activity_log where entity_id = $1`, [tenant.id])
    expect(log).toEqual({ action: 'tenant.created', actor_id: IDS.users.admin })
  })

  it('refuses a package version that is not listed', async () => {
    const res = await call(ADMIN, 'POST', '/api/admin/tenants', {
      name: 'Old Prices', planCode: 'ai_receptionist', planVersion: '1999-01-v1', setupFeeCents: 0, monthlyRateCents: 0,
      allowances: {}, activationDate: '2026-12-01', businesses: [{ name: 'X', timeZone: 'America/Toronto' }],
    })
    expect(res.statusCode).toBe(422)
    expect(res.json().error.fieldErrors.planVersion).toBeDefined()
  })

  it('lists tenants with a usage warning at 80% or more and searches by name', async () => {
    const list = (await get(ADMIN, '/api/admin/tenants')).json().map((t) => tenantListItemSchema.parse(t))
    const harbour = list.find((t) => t.id === T.harbour)
    const rows = (await usageRows(db, { businessIds: [B.harbourA, B.harbourB] })).filter((r) => r.voiceMinutesUsed >= 80)
    expect(harbour.usageWarning).toBe(rows.length > 0)
    const found = (await get(ADMIN, '/api/admin/tenants?q=maple')).json()
    expect(found.map((t) => t.id)).toEqual([T.maple])
  })

  it('answers 404 for an unknown tenant', async () => {
    expect((await get(ADMIN, '/api/admin/tenants/00000000-0000-4000-8000-000000000000')).statusCode).toBe(404)
    expect((await get(ADMIN, '/api/admin/tenants/not-an-id')).statusCode).toBe(404)
  })
})

describe('tenant status', () => {
  it('suspend signs staff out and sends live channels to fallback; cancel turns everything off; activate leaves channels', async () => {
    const tenant = await createTenant()
    const businessId = tenant.businesses[0].id
    await db.query(`insert into channels (business_id, kind, state) values ($1, 'voice', 'on'), ($1, 'web_chat', 'off')`, [businessId])
    const { id: userId } = await one(`insert into users (email, name, role, tenant_id) values ('staff@test-account.test', 'Tess Staff', 'business_staff', $1) returning id`, [tenant.id])
    await db.query('insert into memberships (user_id, business_id) values ($1, $2)', [userId, businessId])
    expect((await get('staff@test-account.test', '/api/leads')).statusCode).toBe(200)

    const states = async () => Object.fromEntries((await db.query('select kind, state from channels where business_id = $1', [businessId])).rows.map((r) => [r.kind, r.state]))
    const status = (action, reason) => call(ADMIN, 'POST', `/api/admin/tenants/${tenant.id}/status`, { action, reason })

    const suspended = await status('suspend', 'Unpaid invoice')
    expect(suspended.statusCode).toBe(200)
    expect(suspended.json().status).toBe('suspended')
    expect(await states()).toEqual({ form: 'fallback', voice: 'fallback', web_chat: 'off' })
    const staff = await get('staff@test-account.test', '/api/leads')
    expect(staff.statusCode).toBe(403)
    expect(staff.json().error.code).toBe('account_suspended')
    const log = await one(`select level, details from activity_log where entity_id = $1 and action = 'tenant.suspended'`, [tenant.id])
    expect(log.level).toBe('warning')
    expect(log.details).toMatchObject({ from: 'active', to: 'suspended', reason: 'Unpaid invoice', channelsChanged: 2 })

    expect((await status('suspend')).statusCode).toBe(409)

    expect((await status('cancel')).statusCode).toBe(200)
    expect(await states()).toEqual({ form: 'off', voice: 'off', web_chat: 'off' })

    expect((await status('activate')).statusCode).toBe(200)
    expect(await states()).toEqual({ form: 'off', voice: 'off', web_chat: 'off' })
    expect((await as('staff@test-account.test', { fresh: true })).cookie).toBeTruthy()
  })

  it('answers 404 for an unknown tenant and 422 for an unknown action', async () => {
    expect((await call(ADMIN, 'POST', '/api/admin/tenants/00000000-0000-4000-8000-000000000000/status', { action: 'suspend' })).statusCode).toBe(404)
    expect((await call(ADMIN, 'POST', `/api/admin/tenants/${T.maple}/status`, { action: 'delete' })).statusCode).toBe(422)
  })
})

describe('acceptance 8: turning off one channel leaves the others and the leads alone', () => {
  it('changes only that channel, logs a warning, and staff still see their leads', async () => {
    const channels = async () => (await db.query('select id, kind, state from channels where business_id = $1 order by kind', [B.harbourA])).rows
    const before = await channels()
    const voice = before.find((c) => c.kind === 'voice')
    expect(voice).toBeDefined()
    const leadsBefore = (await get(HANA, '/api/leads')).json().total

    const res = await call(ADMIN, 'PATCH', `/api/admin/channels/${voice.id}`, { state: 'off' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ id: voice.id, kind: 'voice', state: 'off' })

    const after = await channels()
    for (const c of after) expect(c.state).toBe(c.id === voice.id ? 'off' : before.find((b) => b.id === c.id).state)
    const leads = await get(HANA, '/api/leads')
    expect(leads.statusCode).toBe(200)
    expect(leads.json().total).toBe(leadsBefore)

    const log = await one(`select level, details from activity_log where entity_id = $1 and action = 'channel.state_changed' order by id desc limit 1`, [voice.id])
    expect(log.level).toBe('warning')
    expect(log.details).toMatchObject({ kind: 'voice', from: voice.state, to: 'off' })

    // Turning it back on is logged as info.
    await call(ADMIN, 'PATCH', `/api/admin/channels/${voice.id}`, { state: voice.state })
    const back = await one(`select level from activity_log where entity_id = $1 order by id desc limit 1`, [voice.id])
    expect(back.level).toBe('info')
  })

  it('answers 404 for an unknown channel and 422 for an empty change', async () => {
    expect((await call(ADMIN, 'PATCH', '/api/admin/channels/00000000-0000-4000-8000-000000000000', { state: 'off' })).statusCode).toBe(404)
    const { id } = await one(`select id from channels where business_id = $1 limit 1`, [B.harbourA])
    expect((await call(ADMIN, 'PATCH', `/api/admin/channels/${id}`, {})).statusCode).toBe(422)
  })
})

describe('business profile, routing and FAQs', () => {
  it('updates the profile and logs the field names', async () => {
    const tenant = await createTenant()
    const id = tenant.businesses[0].id
    const hours = { mon: { open: '08:00', close: '16:00' }, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null }
    const res = await call(ADMIN, 'PATCH', `/api/admin/businesses/${id}`, { name: 'Renamed Shop', hours })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ name: 'Renamed Shop', hours, timeZone: 'America/Toronto' })
    const log = await one(`select details from activity_log where entity_id = $1 and action = 'business.profile_changed'`, [id])
    expect(log.details.fields).toEqual(['name', 'hours'])
    expect((await call(ADMIN, 'PATCH', `/api/admin/businesses/${id}`, { timeZone: 'Mars/Base' })).statusCode).toBe(422)
  })

  it('changes routing and logs routing.changed', async () => {
    const res = await call(ADMIN, 'PATCH', `/api/admin/businesses/${B.harbourB}/routing`, { callbackInbox: 'Desk@Harbour.test', fallbackDestination: '+1 416 555 0100' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ callbackInbox: 'desk@harbour.test', fallbackDestination: '+1 416 555 0100' })
    const log = await one(`select level from activity_log where entity_id = $1 and action = 'routing.changed'`, [B.harbourB])
    expect(log.level).toBe('info')
    expect((await call(ADMIN, 'PATCH', `/api/admin/businesses/${B.harbourB}/routing`, { callbackInbox: 'nope', fallbackDestination: '' })).statusCode).toBe(422)
  })

  it('publishes FAQs as a new version and keeps the old ones', async () => {
    const before = (await get(ADMIN, `/api/admin/businesses/${B.harbourA}/faqs`)).json()
    const items = [{ question: 'Do you open on Saturdays?', answer: 'Yes, 10 am to 2 pm.' }]
    const res = await call(ADMIN, 'PUT', `/api/admin/businesses/${B.harbourA}/faqs`, { approverName: 'Office manager', items })
    expect(res.statusCode).toBe(201)
    const nextVersion = (before.live?.version ?? 0) + 1
    expect(res.json()).toMatchObject({ version: nextVersion, approverName: 'Office manager', items })
    const after = (await get(ADMIN, `/api/admin/businesses/${B.harbourA}/faqs`)).json()
    expect(after.live.version).toBe(nextVersion)
    expect(after.versions.map((v) => v.version)).toEqual([nextVersion, ...before.versions.map((v) => v.version)])
    const { n } = await one('select count(*)::int as n from faq_sets where business_id = $1', [B.harbourA])
    expect(n).toBe(before.versions.length + 1)

    const tooMany = Array.from({ length: 26 }, (_, i) => ({ question: `Q${i}`, answer: 'A' }))
    expect((await call(ADMIN, 'PUT', `/api/admin/businesses/${B.harbourA}/faqs`, { approverName: 'X', items: tooMany })).statusCode).toBe(422)
    expect((await get(ADMIN, '/api/admin/businesses/00000000-0000-4000-8000-000000000000/faqs')).statusCode).toBe(404)
  })
})

describe('GET /api/admin/activity', () => {
  it('lists newest first, 50 a page, filtered by level and tenant', async () => {
    const all = activityListResponseSchema.parse((await get(ADMIN, '/api/admin/activity')).json())
    expect(all.pageSize).toBe(50)
    expect(all.items.length).toBe(Math.min(50, all.total))
    const times = all.items.map((i) => i.createdAt)
    expect([...times].sort().reverse()).toEqual(times)

    const warnings = activityListResponseSchema.parse((await get(ADMIN, `/api/admin/activity?level=warning&tenantId=${T.harbour}`)).json())
    expect(warnings.items.length).toBeGreaterThan(0)
    for (const i of warnings.items) expect(i).toMatchObject({ level: 'warning', tenantId: T.harbour })

    const page2 = activityListResponseSchema.parse((await get(ADMIN, '/api/admin/activity?page=2')).json())
    expect(page2.page).toBe(2)
    if (all.total > 50) expect(page2.items[0].id).not.toBe(all.items[0].id)
    expect((await get(ADMIN, '/api/admin/activity?level=loud')).statusCode).toBe(400)
  })
})
