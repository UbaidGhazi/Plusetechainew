import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createDb, migrate, seed, IDS, DEV_AUTH } from '@pulse/db'
import { tenantSchema, usageResponseSchema } from '@pulse/shared'
import { createWhatsAppSimulator } from '@pulse/whatsapp'
import { buildApp } from '../src/app.js'
import { totp } from '../src/auth/totp.js'

// Plan Section 12, step 8: admins add a business's WhatsApp number and see every number's link,
// conversations against the cap and new leads. Only admins; every change is in the activity log.

const SECRET = 'whatsapp-admin-secret-0123456789'
const B = IDS.businesses
const T = IDS.tenants
const ADMIN = 'admin@pulse.test'
const OWNER = 'both@harbour.test'
const SALES = 'sales@pulse.test'
let db
let app

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  app = buildApp({ db, autoDeliver: false, whatsappSecret: SECRET, authRateLimit: { max: 1000, timeWindow: '1 minute' } })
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
const add = (email, businessId, body) => call(email, 'POST', `/api/admin/businesses/${businessId}/whatsapp`, body)

describe('admin: WhatsApp numbers', () => {
  it('only admins can add a number or see the overview', async () => {
    expect((await add(OWNER, B.harbourA, { phoneNumber: '+1 902 555 0101' })).statusCode).toBe(403)
    expect((await add(SALES, B.harbourA, { phoneNumber: '+1 902 555 0101' })).statusCode).toBe(403)
    expect((await call(OWNER, 'GET', '/api/admin/whatsapp')).statusCode).toBe(403)
    const anon = await app.inject({ method: 'GET', url: '/api/admin/whatsapp' })
    expect(anon.statusCode).toBe(401)
  })

  it('adds a number to a business: on, not linked yet, in digits, logged without the full number', async () => {
    const res = await add(ADMIN, B.harbourA, { phoneNumber: '+1 (902) 555-0101', monthlyLimit: 200 })
    expect(res.statusCode).toBe(201)
    expect(res.json()).toMatchObject({ kind: 'whatsapp', state: 'on', phoneNumber: '19025550101', monthlyLimit: 200, linkStatus: null, businessId: B.harbourA })

    const tenant = (await call(ADMIN, 'GET', `/api/admin/tenants/${T.harbour}`)).json()
    tenantSchema.parse(tenant) // the tenant view still has its agreed shape with a WhatsApp channel in it
    expect(tenant.businesses.find((b) => b.id === B.harbourA).channels.map((c) => c.kind)).toContain('whatsapp')

    const { rows } = await db.query(`select details from activity_log where action = 'channel.whatsapp_added'`)
    expect(rows).toEqual([{ details: { numberEnding: '0101', monthlyLimit: 200 } }])
  })

  it('checks the number: format, one per business, not taken, not a voice number', async () => {
    expect((await add(ADMIN, B.harbourB, { phoneNumber: '555' })).json().error.fieldErrors.phoneNumber).toEqual(['Enter the WhatsApp number with its country code, like +1 902 555 0100.'])
    const again = await add(ADMIN, B.harbourA, { phoneNumber: '+1 902 555 0199' })
    expect(again.statusCode).toBe(409)
    expect(again.json().error.message).toBe('This business already has a WhatsApp number.')
    expect((await add(ADMIN, B.harbourB, { phoneNumber: '19025550101' })).json().error.message).toBe('Another business already uses this WhatsApp number.')
    expect((await add(ADMIN, B.harbourB, { phoneNumber: '+1 555 010 0100' })).json().error.message).toBe('That is a voice receptionist number. Use the business’s own WhatsApp number.')
    expect((await add(ADMIN, '00000000-0000-4000-8000-000000000000', { phoneNumber: '+1 902 555 0177' })).statusCode).toBe(404)
  })

  it('the overview shows the link, conversations against the cap, and new leads; usage counts conversations', async () => {
    const sim = createWhatsAppSimulator({
      secret: SECRET,
      businessNumber: '19025550101',
      deliver: async (body, headers) => {
        const res = await app.inject({ method: 'POST', url: '/api/whatsapp/events', payload: body, headers })
        return { status: res.statusCode, json: res.json() }
      },
    })
    await sim.gateway.connection('connected')
    sim.phone('15550601001', 'Ana').says('Do you clean carpets?')
    sim.phone('15550601002', 'Ben').says('What are your hours?')
    await sim.settle()

    const { items } = (await call(ADMIN, 'GET', '/api/admin/whatsapp')).json()
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      businessId: B.harbourA, tenantId: T.harbour, phoneNumber: '19025550101', state: 'on', linkStatus: 'connected',
      conversationsUsed: 2, conversationsLimit: 200, newLeads: 1, leads30Days: 1,
    })
    expect(items[0].lastMessageAt).not.toBeNull()

    const usage = (await call(ADMIN, 'GET', `/api/usage?businessId=${B.harbourA}`)).json()
    usageResponseSchema.parse(usage)
    expect(usage.rows[0]).toMatchObject({ waConversationsUsed: 2, waConversationsLimit: 200 })
    const other = (await call(ADMIN, 'GET', `/api/usage?businessId=${B.harbourB}`)).json()
    expect(other.rows[0].waConversationsUsed).toBeUndefined() // no WhatsApp number, no WhatsApp meter
  })

  it('fallback: the assistant only says the team will reply, and leads are still saved', async () => {
    const id = (await db.query(`select id from channels where kind = 'whatsapp'`)).rows[0].id
    expect((await call(ADMIN, 'PATCH', `/api/admin/channels/${id}`, { state: 'fallback' })).statusCode).toBe(200)
    const sim = createWhatsAppSimulator({
      secret: SECRET,
      businessNumber: '19025550101',
      deliver: async (body, headers) => {
        const res = await app.inject({ method: 'POST', url: '/api/whatsapp/events', payload: body, headers })
        return { status: res.statusCode, json: res.json() }
      },
    })
    sim.phone('15550601003', 'Cy').says('What are your hours?')
    await sim.settle()
    expect(sim.inbox('15550601003')).toEqual(['Thanks for your message. The team will reply here as soon as they can.'])
    const { rows } = await db.query(`select request from leads where contact_phone = '+15550601003'`)
    expect(rows).toEqual([{ request: 'What are your hours?' }])
  })
})
