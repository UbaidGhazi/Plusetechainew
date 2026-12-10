import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createDb, migrate, seed, IDS, DEV_AUTH } from '@pulse/db'
import { meSchema } from '@pulse/shared'
import { buildApp } from '../src/app.js'
import { totp } from '../src/auth/totp.js'

// Three dashboards, step 1 (docs/dashboards-plan.md): each role has one home, the plan decides
// the /app screens, and the API refuses screens outside the plan with "not found".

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

const ADMIN = 'admin@pulse.test'
const LEAD_STAFF = 'sales@pulse.test'
const HARBOUR_OWNER = 'both@harbour.test'
const HARBOUR_STAFF = 'a@harbour.test'
const MAPLE_OWNER = 'staff@maplegrove.test'

const cookies = {}
async function as(email) {
  if (cookies[email]) return cookies[email]
  let res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: DEV_AUTH.password } })
  if (res.json().mfaRequired) {
    const challenge = res.cookies.find((c) => c.name === 'pulse_mfa').value
    res = await app.inject({ method: 'POST', url: '/api/auth/mfa', payload: { code: totp(DEV_AUTH.totpSecret) }, headers: { cookie: `pulse_mfa=${challenge}` } })
  }
  cookies[email] = `pulse_session=${res.cookies.find((c) => c.name === 'pulse_session').value}`
  return cookies[email]
}
const get = async (email, url) => app.inject({ method: 'GET', url, headers: { cookie: await as(email) } })
const me = async (email) => meSchema.parse((await get(email, '/api/me')).json())

describe('one home per role', () => {
  it.each([
    [ADMIN, 'admin', '/admin'],
    [LEAD_STAFF, 'lead_staff', '/leads'],
    [HARBOUR_OWNER, 'owner', '/app'],
    [HARBOUR_STAFF, 'business_staff', '/app'],
  ])('%s is %s and works in %s', async (email, role, home) => {
    const body = await me(email)
    expect(body.user.role).toBe(role)
    expect(body.home).toBe(home)
  })

  it('gives admins and lead staff no /app screens', async () => {
    expect((await me(ADMIN)).screens).toEqual([])
    expect((await me(LEAD_STAFF)).screens).toEqual([])
  })
})

describe('screens follow the plan and the role', () => {
  it('AI Receptionist opens Calls but not Chat widget', async () => {
    const { screens } = await me(HARBOUR_OWNER)
    expect(screens).toContain('calls')
    expect(screens).not.toContain('chat_widget')
  })

  it('Website Lead Desk opens Chat widget but not Calls', async () => {
    const { screens } = await me(MAPLE_OWNER)
    expect(screens).toContain('chat_widget')
    expect(screens).not.toContain('calls')
  })

  it('business staff get no Plan and billing, Team or Businesses screens', async () => {
    const { screens } = await me(HARBOUR_STAFF)
    for (const s of ['billing', 'team', 'businesses']) expect(screens).not.toContain(s)
    expect((await me(HARBOUR_OWNER)).screens).toEqual(expect.arrayContaining(['billing', 'team', 'businesses']))
  })

  it('an owner sees every business in their account; staff only their own', async () => {
    expect((await me(HARBOUR_OWNER)).businesses.map((b) => b.id).sort()).toEqual([B.harbourA, B.harbourB].sort())
    expect((await me(HARBOUR_STAFF)).businesses.map((b) => b.id)).toEqual([B.harbourA])
  })
})

describe('the API checks role, business and plan', () => {
  it('keeps lead staff out of /app and /admin endpoints', async () => {
    expect((await get(LEAD_STAFF, '/api/usage')).statusCode).toBe(403)
    expect((await get(LEAD_STAFF, '/api/tenant')).statusCode).toBe(403)
    expect((await get(LEAD_STAFF, '/api/admin/tenants')).statusCode).toBe(403)
  })

  it('keeps owners and business staff out of /admin endpoints', async () => {
    expect((await get(HARBOUR_OWNER, '/api/admin/tenants')).statusCode).toBe(403)
    expect((await get(HARBOUR_STAFF, '/api/admin/tenants')).statusCode).toBe(403)
  })

  it('shows lead staff only Pulse’s own leads', async () => {
    const res = await get(LEAD_STAFF, '/api/leads?pageSize=100')
    expect(res.statusCode).toBe(200)
    expect(new Set(res.json().items.map((l) => l.businessId))).toEqual(new Set([B.pulse]))
  })

  it('business A cannot read business B’s leads or usage, by list, URL or filter', async () => {
    const harbourLeads = (await get(HARBOUR_OWNER, '/api/leads?pageSize=100')).json().items
    expect(harbourLeads.length).toBeGreaterThan(0)
    expect(harbourLeads.every((l) => [B.harbourA, B.harbourB].includes(l.businessId))).toBe(true)

    const mapleLead = (await get(MAPLE_OWNER, '/api/leads?pageSize=1')).json().items[0]
    expect((await get(HARBOUR_OWNER, `/api/leads/${mapleLead.id}`)).statusCode).toBe(404)
    expect((await get(HARBOUR_OWNER, `/api/leads?businessId=${B.maple}`)).statusCode).toBe(404)
    expect((await get(HARBOUR_OWNER, `/api/usage?businessId=${B.maple}`)).statusCode).toBe(404)
    expect((await get(HARBOUR_STAFF, `/api/leads?businessId=${B.harbourB}`)).statusCode).toBe(404)
  })

  it('answers "not found" for a screen an admin closed, and opens it again on the next request', async () => {
    await db.query(`update subscriptions set closed_screens = '{usage}' where business_id = $1`, [B.maple])
    const closed = await get(MAPLE_OWNER, '/api/usage')
    expect(closed.statusCode).toBe(404)
    expect((await me(MAPLE_OWNER)).screens).not.toContain('usage')

    await db.query(`update subscriptions set closed_screens = '{}' where business_id = $1`, [B.maple])
    expect((await get(MAPLE_OWNER, '/api/usage')).statusCode).toBe(200)
  })

  it('changing a plan changes the screens on the next load', async () => {
    await db.query(`update subscriptions set plan_code = 'phone_web_lead_desk' where business_id = $1`, [B.maple])
    expect((await me(MAPLE_OWNER)).screens).toEqual(expect.arrayContaining(['calls', 'chat_widget']))
    await db.query(`update subscriptions set plan_code = 'website_lead_desk' where business_id = $1`, [B.maple])
    expect((await me(MAPLE_OWNER)).screens).not.toContain('calls')
  })

  it('a Coming soon plan opens nothing, so its leads are "not found"', async () => {
    await db.query(`update subscriptions set plan_code = 'booking_assist' where business_id = $1`, [B.maple])
    expect((await get(MAPLE_OWNER, '/api/leads')).statusCode).toBe(404)
    expect((await me(MAPLE_OWNER)).screens).toEqual([])
    await db.query(`update subscriptions set plan_code = 'website_lead_desk' where business_id = $1`, [B.maple])
  })
})

describe('sign-in and role redirects (step 2)', () => {
  const login = (email) => app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: DEV_AUTH.password } })

  it('asks admins, lead staff and an owner who chose MFA for a code; not business staff', async () => {
    for (const email of [ADMIN, LEAD_STAFF, HARBOUR_OWNER]) expect((await login(email)).json()).toEqual({ mfaRequired: true })
    expect((await login(HARBOUR_STAFF)).json().user.role).toBe('business_staff')
  })

  it('makes an admin or lead staff account without MFA set it up before it is signed in (step 4)', async () => {
    for (const [email, role, home] of [['new.admin@pulse.test', 'admin', '/admin'], ['new.leads@pulse.test', 'lead_staff', '/leads']]) {
      await db.query('insert into users (email, name, role) values ($1, $2, $3)', [email, 'New Person', role])
      if (role === 'lead_staff') await db.query('insert into memberships (user_id, business_id) select id, $2 from users where email = $1', [email, B.pulse])
      const wrong = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: 'wrong' } })
      expect(wrong.statusCode).toBe(401)
      expect(wrong.json().error.message).toBe('That email and password do not match. Check them and try again.')

      const res = await login(email)
      expect(res.statusCode).toBe(200)
      expect(res.json().mfaSetup).toEqual({ secret: DEV_AUTH.totpSecret, uri: expect.stringMatching(/^otpauth:\/\/totp\/Deskavo:/) })
      expect(res.cookies.find((c) => c.name === 'pulse_session')).toBeUndefined()
      const setup = `pulse_mfa=${res.cookies.find((c) => c.name === 'pulse_mfa').value}`

      const bad = await app.inject({ method: 'POST', url: '/api/auth/mfa/setup', payload: { code: '000000' }, headers: { cookie: setup } })
      expect(bad.statusCode).toBe(422)
      expect(bad.json().error.fieldErrors.code[0]).toMatch(/did not work/)
      // A setup challenge is not a sign-in challenge.
      const asSignIn = await app.inject({ method: 'POST', url: '/api/auth/mfa', payload: { code: totp(DEV_AUTH.totpSecret) }, headers: { cookie: setup } })
      expect(asSignIn.statusCode).toBe(401)

      const ok = await app.inject({ method: 'POST', url: '/api/auth/mfa/setup', payload: { code: totp(DEV_AUTH.totpSecret) }, headers: { cookie: setup } })
      expect(ok.statusCode).toBe(200)
      expect(ok.json().home).toBe(home)
      expect(ok.cookies.find((c) => c.name === 'pulse_session')).toBeDefined()
      const { rows } = await db.query('select mfa_enabled from users where email = $1', [email])
      expect(rows[0].mfa_enabled).toBe(true)
      // Next time: the usual code prompt, no new secret.
      expect((await login(email)).json()).toEqual({ mfaRequired: true })
    }
  })

  it('lets an owner without MFA sign in (MFA is offered, not required)', async () => {
    const res = await login(MAPLE_OWNER)
    expect(res.statusCode).toBe(200)
    expect(res.json().home).toBe('/app')
  })

  it('returns each role its home in the sign-in answer itself', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: HARBOUR_STAFF, password: DEV_AUTH.password } })
    expect(meSchema.parse(res.json()).home).toBe('/app')
  })
})

