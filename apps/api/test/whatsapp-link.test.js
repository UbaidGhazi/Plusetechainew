import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createDb, migrate, seed, IDS, DEV_AUTH } from '@pulse/db'
import { createWhatsAppSimulator } from '@pulse/whatsapp'
import { buildApp } from '../src/app.js'
import { totp } from '../src/auth/totp.js'

// Plan Section 12, step 9: the owner links the business's WhatsApp number by QR in the dashboard,
// sees the link status and chooses who answers. Owners only, their own businesses only. QR codes are
// shown, never stored, and expire.

const SECRET = 'whatsapp-link-secret-0123456789'
const NUMBER = '19025550101'
const B = IDS.businesses
const ADMIN = 'admin@pulse.test'
const OWNER = 'both@harbour.test'
const STAFF = 'a@harbour.test'
const OTHER_OWNER = 'staff@maplegrove.test'
let db
let app
let clock = Date.parse('2026-12-17T15:00:00Z')

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  app = buildApp({ db, autoDeliver: false, now: () => clock, whatsappSecret: SECRET, authRateLimit: { max: 1000, timeWindow: '1 minute' } })
  await app.ready()
}, 60_000)
afterAll(async () => {
  await app?.close()
  await db?.close()
})

const sessions = {}
async function as(email) {
  if (sessions[email]) return sessions[email]
  let res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: DEV_AUTH.password } })
  if (res.json().mfaRequired) {
    const challenge = res.cookies.find((c) => c.name === 'pulse_mfa').value
    res = await app.inject({ method: 'POST', url: '/api/auth/mfa', payload: { code: totp(DEV_AUTH.totpSecret) }, headers: { cookie: `pulse_mfa=${challenge}` } })
  }
  const cookie = `pulse_session=${res.cookies.find((c) => c.name === 'pulse_session').value}`
  const csrf = (await app.inject({ method: 'GET', url: '/api/auth/csrf', headers: { cookie } })).json().token
  return (sessions[email] = { cookie, csrf })
}
async function call(email, method, url, body) {
  const s = await as(email)
  return app.inject({ method, url, payload: body, headers: { cookie: s.cookie, ...(method === 'GET' ? {} : { 'x-csrf-token': s.csrf }) } })
}
const gateway = () =>
  createWhatsAppSimulator({
    secret: SECRET,
    businessNumber: NUMBER,
    now: () => clock,
    deliver: async (body, headers) => {
      const res = await app.inject({ method: 'POST', url: '/api/whatsapp/events', payload: body, headers })
      return { status: res.statusCode, json: res.json() }
    },
  }).gateway

describe('owner: link WhatsApp by QR', () => {
  it('has no WhatsApp screen until Deskavo adds a number; then owners get it, staff do not', async () => {
    expect((await call(OWNER, 'GET', '/api/me')).json().screens).not.toContain('whatsapp')
    expect((await call(OWNER, 'GET', '/api/app/whatsapp')).statusCode).toBe(404)

    expect((await call(ADMIN, 'POST', `/api/admin/businesses/${B.harbourA}/whatsapp`, { phoneNumber: `+${NUMBER}`, monthlyLimit: 100 })).statusCode).toBe(201)
    delete sessions[OWNER] // screens are read at sign-in
    const me = (await call(OWNER, 'GET', '/api/me')).json()
    expect(me.screens).toContain('whatsapp')
    expect(me.businesses.find((b) => b.id === B.harbourA).screens).toContain('whatsapp')
    expect(me.businesses.find((b) => b.id === B.harbourB).screens).not.toContain('whatsapp')

    expect((await call(STAFF, 'GET', '/api/app/whatsapp')).statusCode).toBe(403)
    expect((await call(OTHER_OWNER, 'GET', '/api/app/whatsapp')).statusCode).toBe(404)
  })

  it('shows the gateway’s latest QR code as a picture until the number is linked', async () => {
    let [n] = (await call(OWNER, 'GET', '/api/app/whatsapp')).json().items
    expect(n).toMatchObject({ businessId: B.harbourA, phoneNumber: NUMBER, assistant: 'on', linkStatus: null, qr: null, conversationsLimit: 100 })

    const g = gateway()
    await g.qr('2@first-code,abc')
    await g.qr('2@second-code,def')
    ;[n] = (await call(OWNER, 'GET', '/api/app/whatsapp')).json().items
    expect(n.qr.svg).toMatch(/^<svg/)

    // Never stored: not in the event log, not in the activity log.
    const stored = await db.query(`select response::text as r from wa_events where type = 'qr'`)
    expect(stored.rows.every((r) => !r.r.includes('second-code'))).toBe(true)
    const logged = await db.query(`select details::text as d from activity_log`)
    expect(logged.rows.some((r) => r.d.includes('code,'))).toBe(false)

    clock += 61_000 // too old to scan
    ;[n] = (await call(OWNER, 'GET', '/api/app/whatsapp')).json().items
    expect(n.qr).toBeNull()

    await g.qr('2@third-code,ghi')
    await g.connection('connected')
    ;[n] = (await call(OWNER, 'GET', '/api/app/whatsapp')).json().items
    expect(n).toMatchObject({ linkStatus: 'connected', qr: null })
    expect(n.linkSeenAt).not.toBeNull()
  })

  it('the owner chooses who answers; Deskavo’s "off" stays off', async () => {
    const set = (assistant, businessId = B.harbourA, email = OWNER) => call(email, 'PATCH', `/api/app/whatsapp/${businessId}`, { assistant })
    expect((await set('fallback')).statusCode).toBe(204)
    expect((await db.query(`select state from channels where kind = 'whatsapp'`)).rows[0].state).toBe('fallback')
    const { rows } = await db.query(`select details from activity_log where action = 'channel.state_changed' order by id desc limit 1`)
    expect(rows[0].details).toEqual({ kind: 'whatsapp', from: 'on', to: 'fallback', by: 'owner' })

    expect((await set('off')).statusCode).toBe(422) // only Deskavo turns it off
    expect((await set('on', B.harbourB)).statusCode).toBe(404) // no WhatsApp number there
    expect((await set('on', B.maple)).statusCode).toBe(404) // not theirs
    expect((await set('on', B.harbourA, OTHER_OWNER)).statusCode).toBe(404)

    await db.query(`update channels set state = 'off' where kind = 'whatsapp'`)
    const res = await set('on')
    expect(res.statusCode).toBe(409)
    expect(res.json().error.message).toBe('Deskavo has turned WhatsApp off for this business. Contact Deskavo to turn it back on.')
  })
})
