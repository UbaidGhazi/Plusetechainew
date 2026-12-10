import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createDb, migrate, seed, DEV_AUTH } from '@pulse/db'
import { PLANS } from '@pulse/shared'
import { buildApp } from '../src/app.js'
import { totp } from '../src/auth/totp.js'

// Plan request flow, step 6 (docs/dashboards-plan.md): /signup request → admin approval →
// owner setup → activation. Brief test: "A plan request creates no account until an admin approves it."

let db
let app

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  app = buildApp({
    db, autoDeliver: false,
    authRateLimit: { max: 1000, timeWindow: '1 minute' },
    inquiryRateLimit: { max: 1000, timeWindow: '1 minute' },
  })
  await app.ready()
}, 60_000)
afterAll(async () => {
  await app?.close()
  await db?.close()
})

const ADMIN = 'admin@pulse.test'
const OWNER = 'jo@northshore.test'
// A live plan with a phone line, so channels can be checked.
const PLAN = PLANS.find((p) => !p.comingSoon && p.agents.includes('voice'))
const COMING_SOON = PLANS.find((p) => p.comingSoon)

const sessions = {}
async function as(email) {
  if (sessions[email]) return sessions[email]
  let res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: DEV_AUTH.password } })
  if (res.json().mfaRequired) {
    const challenge = res.cookies.find((c) => c.name === 'pulse_mfa').value
    res = await app.inject({ method: 'POST', url: '/api/auth/mfa', payload: { code: totp(DEV_AUTH.totpSecret) }, headers: { cookie: `pulse_mfa=${challenge}` } })
  }
  const session = res.cookies.find((c) => c.name === 'pulse_session')
  if (!session) return { res }
  const cookie = `pulse_session=${session.value}`
  const csrf = (await app.inject({ method: 'GET', url: '/api/auth/csrf', headers: { cookie } })).json().token
  sessions[email] = { cookie, csrf, res }
  return sessions[email]
}
async function call(email, method, url, body) {
  const s = await as(email)
  return app.inject({ method, url, payload: body, headers: { cookie: s.cookie, ...(method === 'GET' ? {} : { 'x-csrf-token': s.csrf }) } })
}
const get = (email, url) => call(email, 'GET', url)
const count = async (sql, params) => Number((await db.query(sql, params)).rows[0].n)

const form = (over = {}) => ({
  planCode: PLAN.code,
  name: 'Jo North',
  email: OWNER,
  phone: '416-555-0199',
  businessName: 'North Shore Clinic',
  timeZone: 'America/Toronto',
  note: 'Two front-desk staff.',
  consent: true,
  idempotencyKey: crypto.randomUUID(),
  ...over,
})
const send = (body) => app.inject({ method: 'POST', url: '/api/plan-requests', payload: body })
const DAY = { open: '09:00', close: '17:00' }
const HOURS = { mon: DAY, tue: DAY, wed: DAY, thu: DAY, fri: DAY, sat: null, sun: null }

describe('POST /api/plan-requests (visitor)', () => {
  it('checks the form, and refuses Coming soon plans', async () => {
    const res = await send(form({ email: 'nope', consent: false, planCode: COMING_SOON.code }))
    expect(res.statusCode).toBe(422)
    const errors = res.json().error.fieldErrors
    expect(errors.email).toBeDefined()
    expect(errors.consent).toBeDefined()
    expect(errors.planCode).toEqual(['Choose one of the plans available now.'])
  })

  it('stores nothing when the spam trap is filled', async () => {
    const before = await count('select count(*) as n from plan_requests')
    const res = await send(form({ website: 'http://spam.test' }))
    expect(res.statusCode).toBe(201)
    expect(await count('select count(*) as n from plan_requests')).toBe(before)
  })

  it('creates a pending request and no account; a repeat returns the same reference', async () => {
    const users = await count('select count(*) as n from users')
    const tenants = await count('select count(*) as n from tenants')
    const body = form()
    const first = await send(body)
    expect(first.statusCode).toBe(201)
    expect(first.json().reference).toMatch(/^PR-\d{6}$/)
    expect((await send(body)).json().reference).toBe(first.json().reference) // same key
    const again = await send(form()) // same person and plan, new key
    expect(again.statusCode).toBe(200)
    expect(again.json().reference).toBe(first.json().reference)
    // Brief: no account until an admin approves it.
    expect(await count('select count(*) as n from users')).toBe(users)
    expect(await count('select count(*) as n from tenants')).toBe(tenants)
    expect(await count(`select count(*) as n from users where email = $1`, [OWNER])).toBe(0)
    // The log has no contact details.
    const { rows } = await db.query(`select details from activity_log where action = 'plan_request.created'`)
    expect(JSON.stringify(rows)).not.toContain(OWNER)
    // And the person cannot sign in.
    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: OWNER, password: DEV_AUTH.password } })
    expect(login.statusCode).toBe(401)
  })
})

describe('the whole flow', () => {
  let requestId
  let tenantId
  let businessId

  it('shows the request to admins only, and counts it on the Overview', async () => {
    expect((await get('both@harbour.test', '/api/admin/plan-requests')).statusCode).toBe(403)
    const list = (await get(ADMIN, '/api/admin/plan-requests')).json().items
    const r = list.find((x) => x.email === OWNER)
    expect(r).toMatchObject({ status: 'pending', planCode: PLAN.code, businessName: 'North Shore Clinic', name: 'Jo North' })
    requestId = r.id
    const overview = (await get(ADMIN, '/api/admin/overview')).json()
    expect(overview.pendingApprovals).toBeGreaterThanOrEqual(2) // the seeded routing request and this one
  })

  it('refuses an owner email that is already taken', async () => {
    const res = await call(ADMIN, 'POST', `/api/admin/plan-requests/${requestId}/decision`, {
      decision: 'approve', planCode: PLAN.code, businessName: 'North Shore Clinic', timeZone: 'America/Toronto',
      ownerName: 'Jo North', ownerEmail: 'a@harbour.test', billingDay: 5,
    })
    expect(res.statusCode).toBe(422)
    expect(res.json().error.fieldErrors.ownerEmail).toBeDefined()
    expect(await count(`select count(*) as n from tenants where name = 'North Shore Clinic'`)).toBe(0)
  })

  it('approving creates the account (setting up), the business, its channels switched off and the owner', async () => {
    const res = await call(ADMIN, 'POST', `/api/admin/plan-requests/${requestId}/decision`, {
      decision: 'approve', planCode: PLAN.code, businessName: 'North Shore Clinic', timeZone: 'America/Toronto',
      ownerName: 'Jo North', ownerEmail: OWNER, billingDay: 5, note: 'Agreed on a call',
    })
    expect(res.statusCode, res.body).toBe(200)
    expect(res.json()).toMatchObject({ status: 'approved', decidedBy: 'Ava Admin', decisionNote: 'Agreed on a call' })
    tenantId = res.json().tenantId
    const { rows: [t] } = await db.query('select status, plan_code, billing_day, allowances from tenants where id = $1', [tenantId])
    expect(t).toMatchObject({ status: 'onboarding', plan_code: PLAN.code, billing_day: 5, allowances: {} })
    const { rows: biz } = await db.query('select id from businesses where tenant_id = $1', [tenantId])
    businessId = biz[0].id
    const { rows: channels } = await db.query('select kind, state from channels where business_id = $1 order by kind', [businessId])
    expect(channels.length).toBeGreaterThan(0)
    expect(channels.every((c) => c.state === 'off')).toBe(true)
    expect(channels.map((c) => c.kind)).toContain('voice')
    const { rows: [owner] } = await db.query('select role, tenant_id, mfa_enabled from users where email = $1', [OWNER])
    expect(owner).toMatchObject({ role: 'owner', tenant_id: tenantId, mfa_enabled: false })
    const again = await call(ADMIN, 'POST', `/api/admin/plan-requests/${requestId}/decision`, { decision: 'reject' })
    expect(again.statusCode).toBe(409)
  })

  it('the account cannot be switched to active by hand while it sets up', async () => {
    const res = await call(ADMIN, 'POST', `/api/admin/tenants/${tenantId}/status`, { action: 'activate' })
    expect(res.statusCode).toBe(409)
    expect(res.json().error.message).toMatch(/still setting up/)
  })

  it('the owner signs in to an account with no screens yet, only the setup', async () => {
    const me = (await get(OWNER, '/api/me')).json()
    expect(me.tenant.status).toBe('onboarding')
    expect(me.screens).toEqual([])
    expect((await get(OWNER, '/api/app/overview')).statusCode).toBe(404)
    const setup = (await get(OWNER, '/api/app/setup')).json()
    expect(setup).toMatchObject({ accountName: 'North Shore Clinic', submittedAt: null })
    expect(setup.businesses).toHaveLength(1)
    expect((await get('both@harbour.test', '/api/app/setup')).statusCode).toBe(404) // an active account
  })

  it('checks the setup, then submits it for activation once', async () => {
    const bad = await call(OWNER, 'POST', '/api/app/activation', { businesses: [{ businessId, timeZone: 'America/Toronto', hours: HOURS, callbackInbox: 'x', fallbackDestination: '', faqs: [] }] })
    expect(bad.statusCode).toBe(422)
    const body = {
      businesses: [{
        businessId, timeZone: 'America/Vancouver', hours: HOURS, callbackInbox: 'desk@northshore.test',
        fallbackDestination: 'Front desk voicemail', faqs: [{ question: 'Do you take walk-ins?', answer: 'Yes, until 4 pm.' }],
      }],
    }
    const res = await call(OWNER, 'POST', '/api/app/activation', body)
    expect(res.statusCode, res.body).toBe(201)
    expect((await call(OWNER, 'POST', '/api/app/activation', body)).statusCode).toBe(409)
    const { rows: [b] } = await db.query('select time_zone, callback_inbox from businesses where id = $1', [businessId])
    expect(b).toEqual({ time_zone: 'America/Vancouver', callback_inbox: 'desk@northshore.test' })
    expect(await count('select count(*) as n from faq_sets where business_id = $1', [businessId])).toBe(0) // not live yet
    expect((await get(OWNER, '/api/app/setup')).json().submittedAt).not.toBeNull()
  })

  it('approving the activation makes the account active, the channels on and the FAQs live', async () => {
    const pending = (await get(ADMIN, '/api/admin/change-requests')).json().items.find((r) => r.kind === 'activation' && r.tenantId === tenantId)
    const res = await call(ADMIN, 'POST', `/api/admin/change-requests/${pending.id}/decision`, { decision: 'approve' })
    expect(res.statusCode, res.body).toBe(200)
    const { rows: [t] } = await db.query('select status from tenants where id = $1', [tenantId])
    expect(t.status).toBe('active')
    const { rows: channels } = await db.query('select state from channels where business_id = $1', [businessId])
    expect(channels.every((c) => c.state === 'on')).toBe(true)
    const { rows: [faq] } = await db.query('select version, approver_name from faq_sets where business_id = $1', [businessId])
    expect(faq).toEqual({ version: 1, approver_name: 'Ava Admin' })
    // The owner's screens open on the next load.
    const me = (await get(OWNER, '/api/me')).json()
    expect(me.screens).toContain('overview')
    expect((await get(OWNER, '/api/app/setup')).statusCode).toBe(404)
    expect((await get(OWNER, '/api/app/overview')).statusCode).toBe(200)
  })

  it('a rejected request creates nothing', async () => {
    const sent = await send(form({ email: 'kai@east.test', businessName: 'East End Dental' }))
    const id = (await get(ADMIN, '/api/admin/plan-requests')).json().items.find((x) => x.email === 'kai@east.test').id
    const users = await count('select count(*) as n from users')
    const res = await call(ADMIN, 'POST', `/api/admin/plan-requests/${id}/decision`, { decision: 'reject', note: 'Outside our area' })
    expect(sent.statusCode).toBe(201)
    expect(res.json()).toMatchObject({ status: 'rejected', decisionNote: 'Outside our area', tenantId: null })
    expect(await count('select count(*) as n from users')).toBe(users)
    expect((await get(ADMIN, '/api/admin/plan-requests?status=decided')).json().items.map((r) => r.id)).toContain(id)
  })
})

