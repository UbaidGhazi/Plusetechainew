import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createDb, migrate, seed, IDS, DEV_AUTH } from '@pulse/db'
import { buildApp } from '../src/app.js'
import { totp } from '../src/auth/totp.js'

// Admin panel API, step 4 (docs/dashboards-plan.md): Overview, Dashboard access, Approvals,
// Plans and pricing, Billing status, Users (with MFA reset) and usage export by customer.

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

const ADMIN = 'admin@pulse.test'
const LEAD_STAFF = 'sales@pulse.test'
const HARBOUR_OWNER = 'both@harbour.test'
const HARBOUR_STAFF = 'a@harbour.test'
const MAPLE_OWNER = 'staff@maplegrove.test'

const login = (email) => app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: DEV_AUTH.password } })

const sessions = {}
async function as(email, { fresh = false } = {}) {
  if (sessions[email] && !fresh) return sessions[email]
  let res = await login(email)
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
async function call(email, method, url, body, { fresh = false } = {}) {
  const s = await as(email, { fresh })
  return app.inject({ method, url, payload: body, headers: { cookie: s.cookie, ...(method === 'GET' ? {} : { 'x-csrf-token': s.csrf }) } })
}
const get = (email, url) => call(email, 'GET', url)
const me = async (email) => (await call(email, 'GET', '/api/me', undefined, { fresh: true })).json()
const screensOf = (body, businessId) => body.businesses.find((b) => b.id === businessId)?.screens

describe('who may use the admin panel', () => {
  it.each([LEAD_STAFF, HARBOUR_OWNER, HARBOUR_STAFF])('%s gets 403 on every admin panel endpoint', async (email) => {
    for (const url of ['/api/admin/overview', '/api/admin/change-requests', '/api/admin/plans', '/api/admin/users', `/api/admin/tenants/${T.maple}/access`]) {
      expect((await get(email, url)).statusCode, url).toBe(403)
    }
    expect((await call(email, 'PATCH', `/api/admin/businesses/${B.maple}/subscription`, { closedScreens: [] })).statusCode).toBe(403)
  })
})

describe('Overview', () => {
  it('counts active businesses, usage warnings at 80% and over, failed deliveries and pending approvals', async () => {
    const res = await get(ADMIN, '/api/admin/overview')
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.activeBusinesses).toBe(4) // Harbour A and B, Maple, and the platform's own business
    expect(body.accounts).toEqual({ active: 3, suspended: 0, cancelled: 0, onboarding: 0 })
    expect(body.pendingApprovals).toBe(1)
    expect(body.failedDeliveries).toBe(0)
    for (const w of body.usageWarnings) {
      const ratio = Math.max(w.voiceMinutesLimit ? w.voiceMinutesUsed / w.voiceMinutesLimit : 0, w.chatSessionsLimit ? w.chatSessionsUsed / w.chatSessionsLimit : 0)
      expect(ratio).toBeGreaterThanOrEqual(0.8)
      expect(w.tenantName).toBeTruthy()
    }
  })
})

describe('Overview: lead figures', () => {
  it('counts this month by status and by source, last month, overdue leads and this week’s follow-ups', async () => {
    const { leads, followUps } = (await get(ADMIN, '/api/admin/overview')).json()
    const total = (o) => Object.values(o).reduce((a, b) => a + b, 0)
    const month = (n) => `date_trunc('month', created_at at time zone 'America/Toronto') = date_trunc('month', now() at time zone 'America/Toronto') - interval '${n} month'`
    const count = async (where) => (await db.query(`select count(*)::int as n from leads where ${where}`)).rows[0].n
    expect(leads.thisMonth).toBe(await count(month(0)))
    expect(leads.lastMonth).toBe(await count(month(1)))
    expect(leads.bookedThisMonth).toBe(await count(`${month(0)} and status = 'booked'`))
    expect(total(leads.byStatus)).toBe(leads.thisMonth)
    expect(total(leads.byChannel)).toBe(leads.thisMonth)
    const { counts } = (await get(ADMIN, '/api/leads')).json()
    expect(leads.overdue).toBe(counts.overdue)
    expect(leads.open).toBe(counts.open)
    expect(new Date(`${followUps.start}T00:00:00Z`).getUTCDay()).toBe(0)
    const end = new Date(Date.parse(`${followUps.start}T00:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10)
    expect(followUps.items).toHaveLength(Math.min(100, await count(`status not in ('booked', 'closed') and due_date between '${followUps.start}' and '${end}'`)))
  })
})

describe('My profile', () => {
  it('shows and changes only the signed-in person’s own name and emails', async () => {
    const before = (await get(HARBOUR_STAFF, '/api/profile')).json()
    expect(before).toMatchObject({ email: HARBOUR_STAFF, role: 'business_staff', notifyEmail: true })
    expect(before.leads.owned).toBeGreaterThanOrEqual(before.leads.booked)
    const res = await call(HARBOUR_STAFF, 'PATCH', '/api/profile', { name: '  Hana Leigh ', role: 'admin', email: 'x@example.test' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ name: 'Hana Leigh', email: HARBOUR_STAFF, role: 'business_staff', notifyEmail: true })
    expect((await call(HARBOUR_STAFF, 'PATCH', '/api/profile', { notifyEmail: false })).json()).toMatchObject({ name: 'Hana Leigh', notifyEmail: false })
    expect((await get(HARBOUR_OWNER, '/api/profile')).json()).toMatchObject({ email: HARBOUR_OWNER, notifyEmail: true })
    await call(HARBOUR_STAFF, 'PATCH', '/api/profile', { name: before.name, notifyEmail: true })
  })

  it('refuses an empty name, no change, no CSRF token and nobody signed in', async () => {
    expect((await call(HARBOUR_STAFF, 'PATCH', '/api/profile', { name: ' ' })).statusCode).toBe(422)
    expect((await call(HARBOUR_STAFF, 'PATCH', '/api/profile', { role: 'admin' })).statusCode).toBe(422)
    const { cookie } = await as(HARBOUR_STAFF)
    expect((await app.inject({ method: 'PATCH', url: '/api/profile', payload: { name: 'X' }, headers: { cookie } })).statusCode).toBe(403)
    expect((await app.inject({ method: 'GET', url: '/api/profile' })).statusCode).toBe(401)
  })
})

describe('Dashboard access', () => {
  it('shows the screens and agents each business’s plan opens, and its owner', async () => {
    const res = await get(ADMIN, `/api/admin/tenants/${T.maple}/access`)
    expect(res.statusCode).toBe(200)
    const [maple] = res.json().businesses
    expect(maple.planCode).toBe('website_lead_desk')
    const screen = (k) => maple.screens.find((s) => s.key === k)
    expect(screen('chat_widget')).toMatchObject({ inPlan: true, open: true, closable: true })
    expect(screen('calls')).toMatchObject({ inPlan: false, open: false, closable: false })
    expect(screen('billing')).toMatchObject({ inPlan: true, closable: false })
    expect(maple.agents.map((a) => a.key)).toEqual(['web_chat', 'form'])
    expect(res.json().owners.map((o) => o.email)).toEqual([MAPLE_OWNER])
    expect(res.json().plans.map((p) => p.code)).not.toContain('reply_studio') // Coming soon: never switchable
  })

  it('answers not found for Pulse’s own account and unknown ids', async () => {
    expect((await get(ADMIN, `/api/admin/tenants/${T.pulse}/access`)).statusCode).toBe(404)
    expect((await get(ADMIN, '/api/admin/tenants/not-an-id/access')).statusCode).toBe(404)
  })

  it('closes a screen the plan opens; the owner loses it on the next load, by URL and API', async () => {
    expect(screensOf(await me(MAPLE_OWNER), B.maple)).toContain('usage')
    const res = await call(ADMIN, 'PATCH', `/api/admin/businesses/${B.maple}/subscription`, { closedScreens: ['usage'] })
    expect(res.statusCode).toBe(200)
    expect(screensOf(await me(MAPLE_OWNER), B.maple)).not.toContain('usage')
    expect((await call(MAPLE_OWNER, 'GET', '/api/usage')).statusCode).toBe(404)
    // Reopen it.
    await call(ADMIN, 'PATCH', `/api/admin/businesses/${B.maple}/subscription`, { closedScreens: [] })
    expect(screensOf(await me(MAPLE_OWNER), B.maple)).toContain('usage')
  })

  it('refuses to close a screen the plan does not open, or one that cannot be closed', async () => {
    for (const closedScreens of [['calls'], ['billing'], ['team']]) {
      const res = await call(ADMIN, 'PATCH', `/api/admin/businesses/${B.maple}/subscription`, { closedScreens })
      expect(res.statusCode).toBe(422)
      expect(res.json().error.fieldErrors.closedScreens).toBeDefined()
    }
  })

  it('refuses a Coming soon plan', async () => {
    const res = await call(ADMIN, 'PATCH', `/api/admin/businesses/${B.maple}/subscription`, { planCode: 'booking_assist' })
    expect(res.statusCode).toBe(422)
  })
})

describe('Billing status', () => {
  it('records the setup fee and invoice status; the owner sees them', async () => {
    const res = await call(ADMIN, 'PATCH', `/api/admin/tenants/${T.maple}/billing`, { invoiceStatus: 'overdue', setupFeeReceived: false })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ setupFeeReceived: false, invoiceStatus: 'overdue' })
    const owner = (await get(MAPLE_OWNER, '/api/app/billing')).json()
    expect(owner.account).toMatchObject({ setupFeeReceived: false, invoiceStatus: 'overdue' })
    const tenant = (await get(ADMIN, `/api/admin/tenants/${T.maple}`)).json()
    expect(tenant).toMatchObject({ setupFeeReceived: false, invoiceStatus: 'overdue' })
    const { rows } = await db.query(`select level from activity_log where action = 'billing.updated' order by created_at desc limit 1`)
    expect(rows[0].level).toBe('warning')
  })

  it('refuses an empty change, an unknown status and Pulse’s own account', async () => {
    expect((await call(ADMIN, 'PATCH', `/api/admin/tenants/${T.maple}/billing`, {})).statusCode).toBe(422)
    expect((await call(ADMIN, 'PATCH', `/api/admin/tenants/${T.maple}/billing`, { invoiceStatus: 'waived' })).statusCode).toBe(422)
    expect((await call(ADMIN, 'PATCH', `/api/admin/tenants/${T.pulse}/billing`, { invoiceStatus: 'paid' })).statusCode).toBe(404)
  })
})

describe('Approvals', () => {
  it('lists the pending routing request and applies it on approval', async () => {
    const list = (await get(ADMIN, '/api/admin/change-requests')).json().items
    expect(list).toHaveLength(1)
    const [request] = list
    expect(request).toMatchObject({ kind: 'routing', status: 'pending', tenantName: 'Harbour Group', businessName: 'Harbour Business B', requestedBy: 'Omar Diaz' })

    const res = await call(ADMIN, 'POST', `/api/admin/change-requests/${request.id}/decision`, { decision: 'approve', note: 'Checked with Omar' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ status: 'approved', decidedBy: 'Ava Admin', decisionNote: 'Checked with Omar' })
    const { rows } = await db.query('select callback_inbox, fallback_destination from businesses where id = $1', [B.harbourB])
    expect(rows[0]).toEqual({ callback_inbox: 'b.team@harbour.test', fallback_destination: 'Voicemail box B' })

    const again = await call(ADMIN, 'POST', `/api/admin/change-requests/${request.id}/decision`, { decision: 'reject' })
    expect(again.statusCode).toBe(409)
    const owner = (await get(HARBOUR_OWNER, `/api/app/businesses/${B.harbourB}`)).json()
    expect(owner.requests.find((r) => r.id === request.id).status).toBe('approved')
  })

  it('creates a new location on the chosen plan when approved, and the owner sees it', async () => {
    const sent = await call(HARBOUR_OWNER, 'POST', '/api/app/change-requests', {
      kind: 'new_business', details: { name: 'Harbour Business C', planCode: 'website_lead_desk', timeZone: 'America/Halifax' },
    })
    expect(sent.statusCode).toBe(201)
    const res = await call(ADMIN, 'POST', `/api/admin/change-requests/${sent.json().id}/decision`, { decision: 'approve' })
    expect(res.statusCode).toBe(200)
    expect(res.json().businessName).toBe('Harbour Business C')
    const owner = await me(HARBOUR_OWNER)
    const created = owner.businesses.find((b) => b.name === 'Harbour Business C')
    expect(created).toMatchObject({ planCode: 'website_lead_desk', timeZone: 'America/Halifax' })
    expect(created.screens).toContain('chat_widget')
    expect(created.screens).not.toContain('calls')
    const { rows } = await db.query('select kind, state from channels where business_id = $1 order by kind', [created.id])
    expect(rows).toEqual([{ kind: 'form', state: 'on' }, { kind: 'web_chat', state: 'off' }])
  })

  it('rejects with a note and changes nothing', async () => {
    const sent = await call(MAPLE_OWNER, 'POST', '/api/app/change-requests', { kind: 'cancellation', businessId: B.maple, details: {} })
    const res = await call(ADMIN, 'POST', `/api/admin/change-requests/${sent.json().id}/decision`, { decision: 'reject', note: 'Called them: they will stay' })
    expect(res.json()).toMatchObject({ status: 'rejected', decisionNote: 'Called them: they will stay' })
    const { rows } = await db.query(`select count(*)::int as n from channels where business_id = $1 and state = 'off'`, [B.maple])
    expect(rows[0].n).toBe(0)
    expect((await get(ADMIN, '/api/admin/change-requests?status=decided')).json().items.length).toBeGreaterThanOrEqual(3)
  })
})

describe('Plans and pricing', () => {
  it('adds a new version; businesses stay on theirs and later plan changes use the new one', async () => {
    const before = (await get(ADMIN, '/api/admin/plans')).json().items.find((p) => p.code === 'ai_receptionist')
    expect(before.versions).toHaveLength(1)
    const old = before.versions[0]
    const res = await call(ADMIN, 'POST', '/api/admin/plans/ai_receptionist/versions', {
      monthlyCents: 8900, setupCents: 14900, limitsText: '1 business and number, 250 AI minutes, 15 FAQs', allowances: { numbers: 1, voiceMinutes: 250, faqs: 15 },
    })
    expect(res.statusCode).toBe(201)
    const [latest] = res.json().versions
    expect(latest).toMatchObject({ monthlyCents: 8900, businesses: 0 })
    expect(latest.version).not.toBe(old.version)
    expect(res.json().versions.find((v) => v.version === old.version).businesses).toBe(2) // Harbour A and B keep theirs

    // Maple moves to AI Receptionist: the newest version, Calls opens, Chat widget closes, voice is added off.
    const moved = await call(ADMIN, 'PATCH', `/api/admin/businesses/${B.maple}/subscription`, { planCode: 'ai_receptionist' })
    expect(moved.statusCode).toBe(200)
    const maple = moved.json().businesses[0]
    expect(maple).toMatchObject({ planCode: 'ai_receptionist', planVersion: latest.version })
    const screens = screensOf(await me(MAPLE_OWNER), B.maple)
    expect(screens).toContain('calls')
    expect(screens).not.toContain('chat_widget')
    expect((await call(MAPLE_OWNER, 'GET', '/api/app/calls')).statusCode).toBe(200)
    expect((await call(MAPLE_OWNER, 'GET', '/api/app/chat-widget')).statusCode).toBe(404)
    const { rows } = await db.query(`select state from channels where business_id = $1 and kind = 'voice'`, [B.maple])
    expect(rows[0].state).toBe('off')
    const { rows: logged } = await db.query(`select details from activity_log where action = 'subscription.plan_changed' and business_id = $1`, [B.maple])
    expect(logged[0].details).toMatchObject({ from: 'website_lead_desk', to: 'ai_receptionist' })
  })

  it('refuses an unknown plan and bad prices', async () => {
    expect((await call(ADMIN, 'POST', '/api/admin/plans/nope/versions', { monthlyCents: 1, setupCents: 1, limitsText: 'x', allowances: {} })).statusCode).toBe(404)
    expect((await call(ADMIN, 'POST', '/api/admin/plans/ai_receptionist/versions', { monthlyCents: -5, setupCents: 1, limitsText: 'x', allowances: {} })).statusCode).toBe(422)
  })
})

describe('Users', () => {
  it('lists people with their account and MFA state', async () => {
    const items = (await get(ADMIN, '/api/admin/users')).json().items
    expect(items[0].role).toBe('admin')
    expect(items.find((u) => u.email === LEAD_STAFF)).toMatchObject({ role: 'lead_staff', mfaEnabled: true, tenantName: null })
    expect(items.find((u) => u.email === MAPLE_OWNER)).toMatchObject({ role: 'owner', mfaEnabled: false, tenantName: 'Maple Grove Realty' })
    expect((await get(ADMIN, '/api/admin/users?role=business_staff')).json().items.every((u) => u.role === 'business_staff')).toBe(true)
    expect((await get(ADMIN, '/api/admin/users?q=harbour')).json().items.length).toBeGreaterThan(0)
  })

  it('creates lead staff, who set up MFA at first sign-in and then see Pulse’s leads', async () => {
    const res = await call(ADMIN, 'POST', '/api/admin/users', { name: 'Lee Leads', email: 'lee@pulse.test', role: 'lead_staff' })
    expect(res.statusCode).toBe(201)
    expect(res.json()).toMatchObject({ role: 'lead_staff', mfaEnabled: false, status: 'active' })
    const first = await login('lee@pulse.test')
    expect(first.json().mfaSetup).toBeDefined()
    const setup = `pulse_mfa=${first.cookies.find((c) => c.name === 'pulse_mfa').value}`
    const done = await app.inject({ method: 'POST', url: '/api/auth/mfa/setup', payload: { code: totp(DEV_AUTH.totpSecret) }, headers: { cookie: setup } })
    expect(done.json().home).toBe('/leads')
    expect(done.json().businesses.map((b) => b.id)).toEqual([B.pulse])
  })

  it('creates an owner only for a subscriber account, and refuses a taken email', async () => {
    expect((await call(ADMIN, 'POST', '/api/admin/users', { name: 'No Account', email: 'na@maplegrove.test', role: 'owner' })).statusCode).toBe(422)
    expect((await call(ADMIN, 'POST', '/api/admin/users', { name: 'Pulse Owner', email: 'po@pulse.test', role: 'owner', tenantId: T.pulse })).statusCode).toBe(422)
    expect((await call(ADMIN, 'POST', '/api/admin/users', { name: 'Staff', email: 'st@maplegrove.test', role: 'business_staff', tenantId: T.maple })).statusCode).toBe(422)
    const owner = await call(ADMIN, 'POST', '/api/admin/users', { name: 'Second Owner', email: 'owner2@maplegrove.test', role: 'owner', tenantId: T.maple })
    expect(owner.statusCode).toBe(201)
    expect(owner.json().tenantName).toBe('Maple Grove Realty')
    const taken = await call(ADMIN, 'POST', '/api/admin/users', { name: 'Again', email: MAPLE_OWNER, role: 'owner', tenantId: T.maple })
    expect(taken.statusCode).toBe(409)
  })

  it('changes roles only within Pulse’s team or within one account, never the admin’s own', async () => {
    const users = (await get(ADMIN, '/api/admin/users')).json().items
    const id = (email) => users.find((u) => u.email === email).id
    expect((await call(ADMIN, 'PATCH', `/api/admin/users/${id(LEAD_STAFF)}`, { role: 'owner' })).statusCode).toBe(422)
    expect((await call(ADMIN, 'PATCH', `/api/admin/users/${id(ADMIN)}`, { role: 'lead_staff' })).statusCode).toBe(422)
    const promoted = await call(ADMIN, 'PATCH', `/api/admin/users/${id(HARBOUR_STAFF)}`, { role: 'owner' })
    expect(promoted.json().role).toBe('owner')
    // Signed out at once: the new role applies at the next sign-in.
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: sessions[HARBOUR_STAFF]?.cookie ?? '' } })).statusCode).toBe(401)
    expect((await me(HARBOUR_STAFF)).screens).toContain('billing')
    await call(ADMIN, 'PATCH', `/api/admin/users/${id(HARBOUR_STAFF)}`, { role: 'business_staff' })
    expect((await me(HARBOUR_STAFF)).screens).not.toContain('billing')
  })

  it('suspends a person and signs them out', async () => {
    await as(HARBOUR_STAFF, { fresh: true })
    const users = (await get(ADMIN, '/api/admin/users')).json().items
    const res = await call(ADMIN, 'PATCH', `/api/admin/users/${users.find((u) => u.email === HARBOUR_STAFF).id}`, { status: 'suspended' })
    expect(res.json().status).toBe('suspended')
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: sessions[HARBOUR_STAFF].cookie } })).statusCode).toBe(401)
    expect((await login(HARBOUR_STAFF)).json().error.code).toBe('account_suspended')
  })

  it('resets MFA: signed out, and lead staff set it up again at the next sign-in', async () => {
    await as(LEAD_STAFF, { fresh: true })
    const users = (await get(ADMIN, '/api/admin/users')).json().items
    const res = await call(ADMIN, 'POST', `/api/admin/users/${users.find((u) => u.email === LEAD_STAFF).id}/reset-mfa`)
    expect(res.statusCode).toBe(200)
    expect(res.json().mfaEnabled).toBe(false)
    expect((await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: sessions[LEAD_STAFF].cookie } })).statusCode).toBe(401)
    expect((await login(LEAD_STAFF)).json().mfaSetup).toBeDefined()
    expect((await call(ADMIN, 'POST', `/api/admin/users/${users.find((u) => u.email === ADMIN).id}/reset-mfa`)).statusCode).toBe(422)
  })
})

describe('MFA offered to owners (Settings)', () => {
  it('lets an owner turn MFA on; the next sign-in asks for a code', async () => {
    expect((await get(MAPLE_OWNER, '/api/app/settings')).json().mfaEnabled).toBe(false)
    const start = await call(MAPLE_OWNER, 'POST', '/api/auth/mfa/enroll')
    expect(start.statusCode).toBe(200)
    expect(start.json().secret).toBe(DEV_AUTH.totpSecret)
    const setup = start.cookies.find((c) => c.name === 'pulse_mfa').value
    const s = await as(MAPLE_OWNER)
    const confirm = await app.inject({
      method: 'POST', url: '/api/auth/mfa/enroll/confirm', payload: { code: totp(DEV_AUTH.totpSecret) },
      headers: { cookie: `${s.cookie}; pulse_mfa=${setup}`, 'x-csrf-token': s.csrf },
    })
    expect(confirm.statusCode).toBe(200)
    expect((await get(MAPLE_OWNER, '/api/app/settings')).json().mfaEnabled).toBe(true)
    expect((await login(MAPLE_OWNER)).json()).toEqual({ mfaRequired: true })
    expect((await call(MAPLE_OWNER, 'POST', '/api/auth/mfa/enroll')).statusCode).toBe(409)
  })
})

describe('Usage export by customer', () => {
  it('gives admins one account’s businesses, and others not found', async () => {
    const res = await get(ADMIN, `/api/usage?tenantId=${T.harbour}`)
    expect(res.json().rows.map((r) => r.businessName)).toEqual(['Harbour Business A', 'Harbour Business B', 'Harbour Business C'])
    const csv = await get(ADMIN, `/api/usage?tenantId=${T.harbour}&format=csv`)
    expect(csv.body).not.toContain('Maple')
    expect((await get(HARBOUR_OWNER, `/api/usage?tenantId=${T.harbour}`)).statusCode).toBe(404)
  })

  it('shows the per-business channel cap as the limit, as the phone service enforces it', async () => {
    const voice = (await db.query(`select id from channels where business_id = $1 and kind = 'voice'`, [B.harbourA])).rows[0].id
    await call(ADMIN, 'PATCH', `/api/admin/channels/${voice}`, { monthlyLimit: 120 })
    const row = (await get(ADMIN, `/api/usage?businessId=${B.harbourA}`)).json().rows[0]
    expect(row.voiceMinutesLimit).toBe(120)
  })
})
