import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { createDb, migrate, seed, IDS, DEV_AUTH } from '@pulse/db'
import { errorResponseSchema, leadSchema, meSchema, tenantSummarySchema } from '@pulse/shared'
import { buildApp } from '../src/app.js'
import { totp } from '../src/auth/totp.js'
import { authProviderFromEnv } from '../src/auth/providers.js'
import { SESSION_IDLE_MS, SESSION_MAX_MS, MAX_MFA_ATTEMPTS } from '../src/auth/sessions.js'

// Section 5 "done when": permission tests pass and one business cannot see another's data.

let db
let app
let clock
const B = IDS.businesses
const U = IDS.users

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  app = buildApp({ db, authRateLimit: { max: 1000, timeWindow: '1 minute' }, now: () => clock })
  // A test-only admin route, to check the role rule before the admin endpoints exist (Section 7).
  app.get('/api/admin/ping', { config: { access: ['admin'] } }, async () => ({ ok: true }))
  await app.ready()
}, 60_000)
afterAll(async () => {
  await app?.close()
  await db?.close()
})
beforeEach(() => {
  clock = Date.now()
})

const json = { 'content-type': 'application/json' }
const cookiesFrom = (res) => Object.fromEntries(res.cookies.map((c) => [c.name, c]))
const cookieHeader = (jar) => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ')

function request(method, url, { jar = {}, body, headers = {} } = {}) {
  return app.inject({
    method,
    url,
    payload: body,
    headers: { ...(body ? json : {}), ...(Object.keys(jar).length ? { cookie: cookieHeader(jar) } : {}), ...headers },
  })
}

/** Signs in (with the MFA step when the user has it) and returns the cookie jar and CSRF token. */
async function signIn(email) {
  const res = await request('POST', '/api/auth/login', { body: { email, password: DEV_AUTH.password } })
  expect(res.statusCode).toBe(200)
  let jar
  if (res.json().mfaRequired) {
    const challenge = { pulse_mfa: cookiesFrom(res).pulse_mfa.value }
    const mfa = await request('POST', '/api/auth/mfa', { jar: challenge, body: { code: totp(DEV_AUTH.totpSecret) } })
    expect(mfa.statusCode).toBe(200)
    jar = { pulse_session: cookiesFrom(mfa).pulse_session.value }
  } else {
    jar = { pulse_session: cookiesFrom(res).pulse_session.value }
  }
  const csrf = (await request('GET', '/api/auth/csrf', { jar })).json().token
  return { jar, csrf }
}

const leadOf = async (businessId) =>
  (await db.query('select id from leads where business_id = $1 order by ref limit 1', [businessId])).rows[0].id

describe('sign-in', () => {
  it('gives one generic message for a wrong password or an unknown email', async () => {
    const wrong = await request('POST', '/api/auth/login', { body: { email: 'a@harbour.test', password: 'nope' } })
    const unknown = await request('POST', '/api/auth/login', { body: { email: 'nobody@harbour.test', password: DEV_AUTH.password } })
    expect(wrong.statusCode).toBe(401)
    expect(unknown.statusCode).toBe(401)
    expect(wrong.json()).toEqual(unknown.json())
    expect(errorResponseSchema.parse(wrong.json()).error.code).toBe('sign_in_required')
    expect(wrong.cookies).toHaveLength(0)
  })

  it('validates the form fields', async () => {
    const res = await request('POST', '/api/auth/login', { body: { email: 'not-an-email', password: '' } })
    expect(res.statusCode).toBe(422)
    expect(res.json().error.fieldErrors).toMatchObject({ email: ['Enter your email address.'], password: ['Enter your password.'] })
  })

  it('signs in without MFA and sets an HTTP-only session cookie', async () => {
    const res = await request('POST', '/api/auth/login', { body: { email: 'A@Harbour.test ', password: DEV_AUTH.password } })
    expect(res.statusCode).toBe(200)
    const me = meSchema.parse(res.json())
    expect(me.user.name).toBe('Hana Lee')
    expect(me.businesses.map((b) => b.name)).toEqual(['Harbour Business A'])
    expect(me.tenant.name).toBe('Harbour Group')

    const cookie = cookiesFrom(res).pulse_session
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/api' })
    expect(res.body).not.toContain(cookie.value) // the token is never in a response body
    const stored = await db.query('select token_hash from auth_sessions where kind = $1', ['session'])
    expect(stored.rows.map((r) => r.token_hash)).not.toContain(cookie.value) // only its hash is stored
  })

  it('requires the MFA code for enrolled users before any session exists', async () => {
    const res = await request('POST', '/api/auth/login', { body: { email: 'admin@pulse.test', password: DEV_AUTH.password } })
    expect(res.json()).toEqual({ mfaRequired: true })
    const jar = { pulse_mfa: cookiesFrom(res).pulse_mfa.value }
    expect(cookiesFrom(res).pulse_session).toBeUndefined()
    expect((await request('GET', '/api/me', { jar })).statusCode).toBe(401) // a challenge is not a session

    const wrong = await request('POST', '/api/auth/mfa', { jar, body: { code: '000000' } })
    expect(wrong.statusCode).toBe(401)
    expect(wrong.json().error.message).toMatch(/code did not work/)

    const ok = await request('POST', '/api/auth/mfa', { jar, body: { code: totp(DEV_AUTH.totpSecret) } })
    expect(ok.statusCode).toBe(200)
    expect(meSchema.parse(ok.json())).toMatchObject({ user: { role: 'admin' }, tenant: null })
    expect(cookiesFrom(ok).pulse_session.httpOnly).toBe(true)
    // The challenge cannot be used twice.
    expect((await request('POST', '/api/auth/mfa', { jar, body: { code: totp(DEV_AUTH.totpSecret) } })).statusCode).toBe(401)
  })

  it(`ends the challenge after ${MAX_MFA_ATTEMPTS} wrong codes`, async () => {
    const res = await request('POST', '/api/auth/login', { body: { email: 'both@harbour.test', password: DEV_AUTH.password } })
    const jar = { pulse_mfa: cookiesFrom(res).pulse_mfa.value }
    for (let i = 0; i < MAX_MFA_ATTEMPTS; i++) await request('POST', '/api/auth/mfa', { jar, body: { code: '000000' } })
    const last = await request('POST', '/api/auth/mfa', { jar, body: { code: totp(DEV_AUTH.totpSecret) } })
    expect(last.statusCode).toBe(401)
    expect(last.json().error.message).toMatch(/timed out/)
  })

  it('shows suspended accounts a support message, but only after a correct password', async () => {
    const right = await request('POST', '/api/auth/login', { body: { email: 'leo@maplegrove.test', password: DEV_AUTH.password } })
    expect(right.statusCode).toBe(403)
    expect(right.json().error).toMatchObject({ code: 'account_suspended', message: expect.stringMatching(/Contact Deskavo support/) })
    const wrong = await request('POST', '/api/auth/login', { body: { email: 'leo@maplegrove.test', password: 'nope' } })
    expect(wrong.statusCode).toBe(401)
  })

  it('issues a new token on every sign-in', async () => {
    const first = await signIn('a@harbour.test')
    const second = await request('POST', '/api/auth/login', { jar: first.jar, body: { email: 'a@harbour.test', password: DEV_AUTH.password } })
    expect(cookiesFrom(second).pulse_session.value).not.toBe(first.jar.pulse_session)
    expect((await request('GET', '/api/me', { jar: first.jar })).statusCode).toBe(401)
  })

  it('answers a reset request the same way for any email', async () => {
    for (const email of ['a@harbour.test', 'nobody@harbour.test']) {
      const res = await request('POST', '/api/auth/reset', { body: { email } })
      expect(res.statusCode).toBe(202)
      expect(res.body).toBe('')
    }
  })
})

describe('sessions', () => {
  it('signs out and clears the cookie', async () => {
    const { jar, csrf } = await signIn('a@harbour.test')
    const res = await request('POST', '/api/auth/logout', { jar, headers: { 'x-csrf-token': csrf } })
    expect(res.statusCode).toBe(204)
    expect(cookiesFrom(res).pulse_session.value).toBe('')
    expect((await request('GET', '/api/me', { jar })).statusCode).toBe(401)
  })

  it('expires after 30 minutes without a request', async () => {
    const { jar } = await signIn('a@harbour.test')
    clock += SESSION_IDLE_MS - 60_000
    expect((await request('GET', '/api/me', { jar })).statusCode).toBe(200)
    clock += SESSION_IDLE_MS + 1
    const res = await request('GET', '/api/me', { jar })
    expect(res.statusCode).toBe(401)
    expect(res.json().error.code).toBe('sign_in_required')
  })

  it('expires after 12 hours even when in use', async () => {
    const { jar } = await signIn('a@harbour.test')
    const end = clock + SESSION_MAX_MS
    while (clock + 20 * 60_000 < end) {
      clock += 20 * 60_000
      expect((await request('GET', '/api/me', { jar })).statusCode).toBe(200)
    }
    clock = end
    expect((await request('GET', '/api/me', { jar })).statusCode).toBe(401)
  })

  it('refuses a user suspended after signing in, and ends their sessions', async () => {
    const { jar } = await signIn('staff@maplegrove.test')
    await db.query(`update users set status = 'suspended' where id = $1`, [U.maple])
    try {
      const res = await request('GET', '/api/me', { jar })
      expect(res.statusCode).toBe(403)
      expect(res.json().error.code).toBe('account_suspended')
    } finally {
      await db.query(`update users set status = 'active' where id = $1`, [U.maple])
    }
    expect((await request('GET', '/api/me', { jar })).statusCode).toBe(401)
  })

  it('refuses staff of a suspended tenant', async () => {
    const { jar } = await signIn('staff@maplegrove.test')
    await db.query(`update tenants set status = 'suspended' where id = $1`, [IDS.tenants.maple])
    try {
      expect((await request('GET', '/api/me', { jar })).json().error.code).toBe('account_suspended')
      const again = await request('POST', '/api/auth/login', { body: { email: 'staff@maplegrove.test', password: DEV_AUTH.password } })
      expect(again.statusCode).toBe(403)
    } finally {
      await db.query(`update tenants set status = 'active' where id = $1`, [IDS.tenants.maple])
    }
  })
})

describe('CSRF and Origin', () => {
  it('needs the session CSRF token on signed-in writes', async () => {
    const { jar, csrf } = await signIn('a@harbour.test')
    const none = await request('POST', '/api/auth/logout', { jar })
    const wrong = await request('POST', '/api/auth/logout', { jar, headers: { 'x-csrf-token': 'guess' } })
    for (const res of [none, wrong]) {
      expect(res.statusCode).toBe(403)
      expect(errorResponseSchema.parse(res.json()).error.code).toBe('csrf_failed')
    }
    expect((await request('GET', '/api/me', { jar })).statusCode).toBe(200) // still signed in
    expect((await request('POST', '/api/auth/logout', { jar, headers: { 'x-csrf-token': csrf } })).statusCode).toBe(204)
  })

  it('gives each session its own CSRF token', async () => {
    const a = await signIn('a@harbour.test')
    const b = await signIn('b@harbour.test')
    expect(a.csrf).not.toBe(b.csrf)
    expect((await request('POST', '/api/auth/logout', { jar: a.jar, headers: { 'x-csrf-token': b.csrf } })).statusCode).toBe(403)
  })

  it('refuses sign-in posted from another site', async () => {
    const body = { email: 'a@harbour.test', password: DEV_AUTH.password }
    const evil = await request('POST', '/api/auth/login', { body, headers: { origin: 'https://evil.test' } })
    const crossSite = await request('POST', '/api/auth/login', { body, headers: { 'sec-fetch-site': 'cross-site' } })
    const same = await request('POST', '/api/auth/login', { body, headers: { origin: 'http://localhost:5173', host: 'localhost:5173' } })
    expect(evil.statusCode).toBe(403)
    expect(crossSite.statusCode).toBe(403)
    expect(same.statusCode).toBe(200)
  })

  it('still lets other sites post the public inquiry form', async () => {
    const res = await request('POST', '/api/inquiries', {
      headers: { origin: 'https://client-site.test' },
      body: { name: 'Ada Fern', email: 'ada@example.test', request: 'Hello', consent: true, website: 'bot', idempotencyKey: crypto.randomUUID() },
    })
    expect(res.statusCode).toBe(201)
  })
})

describe('permissions', () => {
  it.each(['/api/me', '/api/tenant', '/api/auth/csrf', '/api/admin/ping'])('visitors get 401 from %s', async (url) => {
    const res = await request('GET', url)
    expect(res.statusCode).toBe(401)
    expect(res.json().error.code).toBe('sign_in_required')
  })

  it('visitors get 401 from a lead', async () => {
    expect((await request('GET', `/api/leads/${await leadOf(B.harbourA)}`)).statusCode).toBe(401)
  })

  it('staff get 403 from admin routes; admins get through', async () => {
    const staff = await signIn('a@harbour.test')
    const res = await request('GET', '/api/admin/ping', { jar: staff.jar })
    expect(res.statusCode).toBe(403)
    expect(res.json().error.code).toBe('not_allowed')
    const admin = await signIn('admin@pulse.test')
    expect((await request('GET', '/api/admin/ping', { jar: admin.jar })).statusCode).toBe(200)
  })

  it('refuses to start if a route forgets to say who may call it', async () => {
    const bare = buildApp({ db })
    expect(() => bare.get('/api/forgot', async () => ({}))).toThrow(/must declare config.access/)
    await bare.close()
  })
})

describe('business scope', () => {
  it("staff see their own business's leads", async () => {
    const { jar } = await signIn('a@harbour.test')
    const id = await leadOf(B.harbourA)
    const res = await request('GET', `/api/leads/${id}`, { jar })
    expect(res.statusCode).toBe(200)
    expect(leadSchema.parse(res.json())).toMatchObject({ id, businessId: B.harbourA, businessName: 'Harbour Business A' })
  })

  it("another business's lead is not found, exactly like a missing one", async () => {
    const { jar } = await signIn('a@harbour.test')
    const other = await request('GET', `/api/leads/${await leadOf(B.harbourB)}`, { jar })
    const otherTenant = await request('GET', `/api/leads/${await leadOf(B.maple)}`, { jar })
    const missing = await request('GET', `/api/leads/${crypto.randomUUID()}`, { jar })
    const malformed = await request('GET', '/api/leads/not-a-uuid', { jar })
    for (const res of [other, otherTenant, missing, malformed]) {
      expect(res.statusCode).toBe(404)
      expect(res.body).toBe(missing.body)
    }
  })

  it('staff with two memberships see both businesses, and nothing else', async () => {
    const { jar } = await signIn('both@harbour.test')
    expect((await request('GET', `/api/leads/${await leadOf(B.harbourA)}`, { jar })).statusCode).toBe(200)
    expect((await request('GET', `/api/leads/${await leadOf(B.harbourB)}`, { jar })).statusCode).toBe(200)
    expect((await request('GET', `/api/leads/${await leadOf(B.maple)}`, { jar })).statusCode).toBe(404)
  })

  it('admins see every business', async () => {
    const { jar } = await signIn('admin@pulse.test')
    for (const b of Object.values(B)) {
      expect((await request('GET', `/api/leads/${await leadOf(b)}`, { jar })).statusCode).toBe(200)
    }
    const me = (await request('GET', '/api/me', { jar })).json()
    expect(me.businesses).toHaveLength(Object.keys(B).length)
  })

  it("GET /api/tenant shows only the user's own businesses", async () => {
    const { jar } = await signIn('a@harbour.test')
    const tenant = tenantSummarySchema.parse((await request('GET', '/api/tenant', { jar })).json())
    expect(tenant).toMatchObject({ id: IDS.tenants.harbour, name: 'Harbour Group' })
    expect(tenant.businesses.map((b) => b.id)).toEqual([B.harbourA])
    expect(tenant.businesses[0].channels.length).toBeGreaterThan(0)
    expect(JSON.stringify(tenant)).not.toMatch(/monthly_rate|monthlyRate|setupFee/)

    const admin = await signIn('admin@pulse.test')
    expect((await request('GET', '/api/tenant', { jar: admin.jar })).statusCode).toBe(403)
  })
})

describe('sign-in tabs', () => {
  const login = (email, portal) => app.inject({ method: 'POST', url: '/api/auth/login', headers: json, payload: { email, password: DEV_AUTH.password, ...(portal ? { portal } : {}) } })

  it('each tab lets in only its own roles; the message comes only after a correct password', async () => {
    const owner = await login('a@harbour.test', 'admin')
    expect(owner.statusCode).toBe(403)
    expect(owner.json().error.message).toBe('This is a business account. Sign in on the Business tab.')
    expect(owner.cookies.some((c) => c.name === 'pulse_session')).toBe(false)
    expect((await login('a@harbour.test', 'lead')).statusCode).toBe(403)
    expect((await login('a@harbour.test', 'business')).statusCode).toBe(200)

    const admin = await login('admin@pulse.test', 'business')
    expect(admin.statusCode).toBe(403)
    expect(admin.json().error.message).toBe('This is an admin account. Sign in on the Admin tab.')
    expect((await login('sales@pulse.test', 'admin')).json().error.message).toBe('This is a lead staff account. Sign in on the Lead staff tab.')

    // A wrong password on the wrong tab still gets the one generic message.
    const wrong = await app.inject({ method: 'POST', url: '/api/auth/login', headers: json, payload: { email: 'a@harbour.test', password: 'nope', portal: 'admin' } })
    expect(wrong.statusCode).toBe(401)
  })
})

describe('auth provider choice', () => {
  it('refuses the dev sign-in outside local development', () => {
    expect(() => authProviderFromEnv({ NODE_ENV: 'production' })).toThrow(/needs the database/)
    expect(() => authProviderFromEnv({ DATABASE_URL: 'postgres://x' })).toThrow(/needs the database/)
    // With the database: our own passwords; the demo-password fallback only in local development.
    expect(authProviderFromEnv({ NODE_ENV: 'production' }, () => {}, { db }).name).toBe('local')
    expect(authProviderFromEnv({ DATABASE_URL: 'postgres://x' }, () => {}, { db }).name).toBe('local')
    expect(authProviderFromEnv({}, () => {}, { db }).name).toBe('local+dev')
    expect(() => authProviderFromEnv({ SUPABASE_URL: 'https://x.supabase.co' })).toThrow(/SUPABASE_ANON_KEY/)
    expect(authProviderFromEnv({}).name).toBe('dev')
    expect(authProviderFromEnv({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'k' }).name).toBe('supabase')
  })

  it('with a hosted database, skips the code at this computer only', async () => {
    const env = { DATABASE_URL: 'postgresql://u:p@db.example.test/x', DEV_SKIP_MFA: 'true' }
    expect(authProviderFromEnv({ ...env, DEV_SKIP_MFA: 'false' }, () => {}, { db }).skipMfa).toBe(false)
    expect(authProviderFromEnv({ ...env, NODE_ENV: 'production' }, () => {}, { db }).skipMfa).toBe(false)
    const provider = authProviderFromEnv(env, () => {}, { db })
    expect(provider.name).toBe('local') // no demo password
    const local = buildApp({ db, authProvider: { ...provider, verifyPassword: async (email) => ({ authUserId: null, mfa: { state: { email } } }) }, authRateLimit: { max: 1000, timeWindow: '1 minute' } })
    await local.ready()
    try {
      const login = async (headers) => (await local.inject({ method: 'POST', url: '/api/auth/login', headers: { 'content-type': 'application/json', ...headers }, payload: { email: 'admin@pulse.test', password: 'x' } })).json()
      expect((await login({ host: 'localhost:5173' })).user.role).toBe('admin')
      expect((await login({ host: '127.0.0.1:3001' })).user.role).toBe('admin')
      for (const headers of [{ host: 'some-tunnel.example.test' }, { host: 'localhost.example.test' }, { host: 'localhost:3001', 'cf-connecting-ip': '203.0.113.9' }, { host: 'localhost:3001', 'x-forwarded-for': '203.0.113.9' }]) {
        const body = await login(headers)
        expect(body.user).toBeUndefined()
        expect(body.mfaRequired || body.mfaSetup).toBeTruthy()
      }
    } finally {
      await local.close()
    }
  })

  it('skips the code step only for the dev sign-in with DEV_SKIP_MFA=true', async () => {
    expect(authProviderFromEnv({}).skipMfa).toBe(false)
    expect(authProviderFromEnv({ DEV_SKIP_MFA: 'true' }).skipMfa).toBe(true)
    expect(authProviderFromEnv({ NODE_ENV: 'production', DEV_SKIP_MFA: 'true' }, () => {}, { db }).skipMfa).toBe(false)
    const local = buildApp({ db, authProvider: authProviderFromEnv({ DEV_SKIP_MFA: 'true' }), authRateLimit: { max: 1000, timeWindow: '1 minute' } })
    await local.ready()
    try {
      const res = await local.inject({ method: 'POST', url: '/api/auth/login', headers: json, payload: { email: 'admin@pulse.test', password: DEV_AUTH.password } })
      expect(res.statusCode).toBe(200)
      expect(res.json().mfaRequired).toBeUndefined()
      expect(res.json().user.role).toBe('admin')
    } finally {
      await local.close()
    }
  })
})
