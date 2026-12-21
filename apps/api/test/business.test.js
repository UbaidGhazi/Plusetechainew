import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createDb, migrate, seed, IDS, DEV_AUTH } from '@pulse/db'
import { buildApp } from '../src/app.js'
import { totp } from '../src/auth/totp.js'
import { staffOf } from '../src/notifications.js'

// Business dashboard API, step 3 (docs/dashboards-plan.md): every /api/app screen checks role,
// business and plan; changes to plan, routing, FAQs and new businesses are requests, not edits.

let db
let app
const B = IDS.businesses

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

const HARBOUR_OWNER = 'both@harbour.test'
const HARBOUR_STAFF = 'a@harbour.test'
const MAPLE_OWNER = 'staff@maplegrove.test'
const LEAD_STAFF = 'sales@pulse.test'
const ADMIN = 'admin@pulse.test'

const sessions = {}
async function as(email, { fresh = false } = {}) {
  if (sessions[email] && !fresh) return sessions[email]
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

describe('Overview', () => {
  it('counts the tiles and shows usage and agents for the person’s businesses only', async () => {
    const owner = (await get(HARBOUR_OWNER, '/api/app/overview')).json()
    expect(Object.keys(owner.counts)).toEqual(['new', 'followUpDue', 'overdue', 'booked'])
    expect(owner.counts.overdue).toBeGreaterThan(0)
    expect(owner.businesses.map((b) => b.businessId).sort()).toEqual([B.harbourA, B.harbourB].sort())
    expect(owner.businesses[0].agents.map((a) => a.key)).toEqual(['voice'])

    const staff = (await get(HARBOUR_STAFF, '/api/app/overview')).json()
    expect(staff.businesses.map((b) => b.businessId)).toEqual([B.harbourA])
  })

  it('gives each business its details, lead counts, next lead, staff and recent lead events', async () => {
    const owner = (await get(HARBOUR_OWNER, '/api/app/overview')).json()
    const a = owner.businesses.find((b) => b.businessId === B.harbourA)
    expect(Object.keys(a.leadCounts)).toEqual(['new', 'followUpDue', 'overdue', 'booked', 'open'])
    expect(a.timeZone).toMatch(/^America\//)
    expect(a.staff.length).toBeGreaterThan(0)
    if (a.upcoming) expect(a.upcoming).toEqual(expect.objectContaining({ leadId: expect.any(String), title: expect.any(String), dueDate: expect.any(String) }))
    expect(a.activity.length).toBeLessThanOrEqual(5)
    for (const e of a.activity) expect(['lead.created', 'lead.assigned', 'lead.status_changed']).toContain(e.action)

    // Staff see only their own business, so no other business's leads or people leak in.
    const staff = (await get(HARBOUR_STAFF, '/api/app/overview')).json()
    expect(staff.businesses).toHaveLength(1)
    expect(staff.businesses[0].businessId).toBe(B.harbourA)
    expect(staff.businesses[0].activity).toEqual(a.activity)
  })

  it('is not for admins or lead staff', async () => {
    expect((await get(ADMIN, '/api/app/overview')).statusCode).toBe(403)
    expect((await get(LEAD_STAFF, '/api/app/overview')).statusCode).toBe(403)
  })
})

describe('Calls (phone plans only)', () => {
  it('lists handled calls with caller, summary and minutes against the cap', async () => {
    const body = (await get(HARBOUR_OWNER, '/api/app/calls')).json()
    expect(body.total).toBeGreaterThan(10)
    const call1 = body.items.find((c) => c.leadId)
    expect(call1).toMatchObject({ caller: expect.any(String), summary: expect.any(String), minutes: expect.any(Number) })
    expect(body.items.some((c) => c.outcome === 'Sent to voicemail' && c.caller === 'Caller left no details')).toBe(true)
    expect(body.usage.find((u) => u.businessId === B.harbourA)).toMatchObject({ limit: 100 })
  })

  it('refuses a Website Lead Desk business, and keeps staff to their own business', async () => {
    expect((await get(MAPLE_OWNER, '/api/app/calls')).statusCode).toBe(404)
    const staff = (await get(HARBOUR_STAFF, '/api/app/calls')).json()
    expect(new Set(staff.items.map((c) => c.businessId))).toEqual(new Set([B.harbourA]))
    expect((await get(HARBOUR_STAFF, `/api/app/calls?businessId=${B.harbourB}`)).statusCode).toBe(404)
  })
})

describe('Chat widget (web chat plans only)', () => {
  it('shows the greeting, approved FAQs, fallback, install key and sessions against the limit', async () => {
    const { items } = (await get(MAPLE_OWNER, '/api/app/chat-widget')).json()
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ businessId: B.maple, greeting: expect.stringContaining('Maple Grove Realty'), sessionsLimit: 200 })
    expect(items[0].siteKey).toEqual(expect.any(String))
    expect(items[0].faqs.length).toBeGreaterThan(0)
  })

  it('refuses an AI Receptionist business', async () => {
    expect((await get(HARBOUR_OWNER, '/api/app/chat-widget')).statusCode).toBe(404)
  })
})

describe('Businesses and business detail (owners)', () => {
  it('lists the owner’s businesses with plan, status and agents; staff get "not found"', async () => {
    const { items, plans } = (await get(HARBOUR_OWNER, '/api/app/businesses')).json()
    expect(items.map((b) => b.name)).toEqual(['Harbour Business A', 'Harbour Business B'])
    expect(items[0]).toMatchObject({ planName: 'AI Receptionist', status: 'active' })
    expect(plans.map((p) => p.code)).not.toContain('booking_assist')
    expect((await get(HARBOUR_STAFF, '/api/app/businesses')).statusCode).toBe(404)
  })

  it('opens the detail with FAQs and pending requests, and not another account’s business', async () => {
    const detail = (await get(HARBOUR_OWNER, `/api/app/businesses/${B.harbourB}`)).json()
    expect(detail).toMatchObject({ name: 'Harbour Business B', faqLimit: 15 })
    expect(detail.requests.map((r) => [r.kind, r.status])).toContainEqual(['routing', 'pending'])
    expect((await get(HARBOUR_OWNER, `/api/app/businesses/${B.maple}`)).statusCode).toBe(404)
  })

  it('lets the owner change hours directly, and logs it', async () => {
    const hours = { mon: { open: '08:00', close: '16:00' }, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null }
    expect((await call(HARBOUR_OWNER, 'PATCH', `/api/app/businesses/${B.harbourA}`, { hours })).statusCode).toBe(204)
    expect((await get(HARBOUR_OWNER, `/api/app/businesses/${B.harbourA}`)).json().hours.mon).toEqual({ open: '08:00', close: '16:00' })
    const { rows } = await db.query(`select 1 from activity_log where action = 'business.updated' and business_id = $1`, [B.harbourA])
    expect(rows).toHaveLength(1)
  })
})

describe('change requests', () => {
  it('records a new business as a request and creates nothing yet', async () => {
    const before = (await db.query('select count(*)::int as n from businesses')).rows[0].n
    const res = await call(HARBOUR_OWNER, 'POST', '/api/app/change-requests', {
      kind: 'new_business', details: { name: 'Harbour Business C', planCode: 'ai_receptionist', timeZone: 'America/Toronto' },
    })
    expect(res.statusCode).toBe(201)
    expect(res.json().status).toBe('pending')
    expect((await db.query('select count(*)::int as n from businesses')).rows[0].n).toBe(before)
  })

  it('refuses Coming soon plans, the current plan, too many FAQs and a second pending request', async () => {
    const post = (body) => call(HARBOUR_OWNER, 'POST', '/api/app/change-requests', body)
    expect((await post({ kind: 'plan_change', businessId: B.harbourA, details: { planCode: 'booking_assist' } })).statusCode).toBe(422)
    expect((await post({ kind: 'plan_change', businessId: B.harbourA, details: { planCode: 'ai_receptionist' } })).statusCode).toBe(422)
    const items = Array.from({ length: 16 }, (_, i) => ({ question: `Q${i}?`, answer: 'A.' }))
    expect((await post({ kind: 'faqs', businessId: B.harbourA, details: { items } })).json().error.fieldErrors.items[0]).toMatch(/up to 15/)
    const again = await post({ kind: 'routing', businessId: B.harbourB, details: { callbackInbox: 'x@harbour.test', fallbackDestination: 'Voicemail' } })
    expect(again.statusCode).toBe(409)
  })

  it('takes a plan change as a request: the plan stays the same until an admin approves', async () => {
    const res = await call(HARBOUR_OWNER, 'POST', '/api/app/change-requests', { kind: 'plan_change', businessId: B.harbourA, details: { planCode: 'phone_web_lead_desk' } })
    expect(res.statusCode).toBe(201)
    expect((await db.query('select plan_code from subscriptions where business_id = $1', [B.harbourA])).rows[0].plan_code).toBe('ai_receptionist')
  })

  it('is for owners only, and only for their own businesses', async () => {
    expect((await call(HARBOUR_STAFF, 'POST', '/api/app/change-requests', { kind: 'cancellation', businessId: B.harbourA, details: {} })).statusCode).toBe(403)
    expect((await call(HARBOUR_OWNER, 'POST', '/api/app/change-requests', { kind: 'cancellation', businessId: B.maple, details: {} })).statusCode).toBe(404)
  })
})

describe('Plan and billing (owners)', () => {
  it('shows plan, version, setup fee, invoice status and requests; no card details', async () => {
    const body = (await get(HARBOUR_OWNER, '/api/app/billing')).json()
    expect(body.account).toEqual({ name: 'Harbour Group', setupFeeReceived: true, invoiceStatus: 'paid' })
    expect(body.items[0]).toMatchObject({ planName: 'AI Receptionist', planVersion: expect.any(String), monthlyCents: 7900, setupCents: 14900 })
    expect(body.requests.some((r) => r.kind === 'plan_change')).toBe(true)
    expect(JSON.stringify(body)).not.toMatch(/card|founding|C\$50/i)
    expect((await get(HARBOUR_STAFF, '/api/app/billing')).statusCode).toBe(404)
  })
})

describe('Team (owners)', () => {
  it('invites a staff member, who can sign in to their business only', async () => {
    const res = await call(MAPLE_OWNER, 'POST', '/api/app/team', { name: 'Nia Park', email: 'nia@maplegrove.test', businessIds: [B.maple] })
    expect(res.statusCode).toBe(201)
    expect(res.json()).toMatchObject({ role: 'business_staff', businessIds: [B.maple] })
    const me = (await get('nia@maplegrove.test', '/api/me')).json()
    expect(me).toMatchObject({ home: '/app' })
    expect(me.screens).not.toContain('team')
  })

  it('refuses another account’s business and a taken email', async () => {
    expect((await call(MAPLE_OWNER, 'POST', '/api/app/team', { name: 'X', email: 'x@maplegrove.test', businessIds: [B.harbourA] })).statusCode).toBe(404)
    expect((await call(MAPLE_OWNER, 'POST', '/api/app/team', { name: 'X', email: 'a@harbour.test', businessIds: [B.maple] })).statusCode).toBe(409)
  })

  it('removes staff: signed out at once, cannot sign in again, history kept', async () => {
    const nia = (await db.query(`select id from users where email = 'nia@maplegrove.test'`)).rows[0].id
    expect((await call(MAPLE_OWNER, 'DELETE', `/api/app/team/${nia}`)).statusCode).toBe(204)
    expect((await get('nia@maplegrove.test', '/api/me')).statusCode).not.toBe(200)
    const again = await as('nia@maplegrove.test', { fresh: true })
    expect(again.res.statusCode).toBe(403)
    expect((await db.query('select status from users where id = $1', [nia])).rows[0].status).toBe('removed')
  })

  it('cannot remove an owner, themselves, or someone in another account; staff cannot open Team', async () => {
    const omar = (await db.query(`select id from users where email = $1`, [HARBOUR_OWNER])).rows[0].id
    const hana = (await db.query(`select id from users where email = $1`, [HARBOUR_STAFF])).rows[0].id
    expect((await call(HARBOUR_OWNER, 'DELETE', `/api/app/team/${omar}`)).statusCode).toBe(404)
    expect((await call(MAPLE_OWNER, 'DELETE', `/api/app/team/${hana}`)).statusCode).toBe(404)
    expect((await get(HARBOUR_STAFF, '/api/app/team')).statusCode).toBe(404)
  })
})

describe('Settings', () => {
  it('turns lead email alerts off for that person only', async () => {
    const hana = (await db.query(`select id from users where email = $1`, [HARBOUR_STAFF])).rows[0].id
    expect(await staffOf(db, B.harbourA)).toContain(hana)
    const res = await call(HARBOUR_STAFF, 'PATCH', '/api/app/settings', { notifyEmail: false })
    expect(res.json()).toEqual({ notifyEmail: false })
    expect(await staffOf(db, B.harbourA)).not.toContain(hana)
    await call(HARBOUR_STAFF, 'PATCH', '/api/app/settings', { notifyEmail: true })
  })
})

describe('plan changes reach the screens', () => {
  it('opens Calls for Maple once its plan includes voice, and closes it again', async () => {
    await db.query(`update subscriptions set plan_code = 'phone_web_lead_desk' where business_id = $1`, [B.maple])
    expect((await get(MAPLE_OWNER, '/api/app/calls')).statusCode).toBe(200)
    await db.query(`update subscriptions set plan_code = 'website_lead_desk' where business_id = $1`, [B.maple])
    expect((await get(MAPLE_OWNER, '/api/app/calls')).statusCode).toBe(404)
  })
})
