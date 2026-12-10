import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createDb, migrate, seed, IDS } from '@pulse/db'
import { createVoiceSimulator } from '@pulse/voice'
import { buildApp } from '../src/app.js'

// Website review, page 10: "Unified Lead Desk — Phone and web inquiries reach the same correct
// business inbox." Harbour Business A moves to the Unified Lead Desk plan and gets a website chat
// key; a phone callback and a website inquiry must both become leads of Business A only.

const SECRET = 'unified-test-secret-0123456789abcdef'
const NUMBER = '+1 555 010 0100' // shared by Harbour Business A (press 1) and B (press 2)
const SITE_KEY = 'pk_test_harbour_a_unified'
const B = IDS.businesses

let db
let app
let sim

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  await db.query(`update subscriptions set plan_code = 'phone_web_lead_desk' where business_id = $1`, [B.harbourA])
  await db.query(
    `insert into channels (business_id, kind, state, monthly_limit, site_key, allowed_domains)
     values ($1, 'web_chat', 'on', 150, $2, '{harbour.test,localhost}')`,
    [B.harbourA, SITE_KEY],
  )
  app = buildApp({ db, autoDeliver: false, voiceSecret: SECRET, notificationSender: { name: 'test', send: async () => {} } })
  await app.ready()
  sim = createVoiceSimulator({
    secret: SECRET,
    deliver: async (body, headers) => {
      const res = await app.inject({ method: 'POST', url: '/api/voice/events', payload: body, headers })
      return { status: res.statusCode, json: res.json() }
    },
  })
}, 60_000)
afterAll(async () => {
  await app?.close()
  await db?.close()
})

const leadsOf = async (businessId) =>
  (await db.query('select channel, request from leads where business_id = $1 order by created_at', [businessId])).rows

describe('Unified Lead Desk: one inbox for phone and web', () => {
  it('a phone callback and a website inquiry both reach Business A, and nothing reaches Business B', async () => {
    const beforeB = (await leadsOf(B.harbourB)).length

    const call = await sim.call(NUMBER)
    await call.press('1')
    await call.say('callback please')
    await call.say('Sam Example')
    await call.say('555 010 9999')
    await call.say('Phone request: quote for a repair.')
    await call.event('call.ended')

    const web = await app.inject({
      method: 'POST',
      url: '/api/inquiries',
      payload: {
        name: 'Robin Park', email: 'robin@example.test', request: 'Web request: quote for a repair.',
        consent: true, website: '', idempotencyKey: crypto.randomUUID(), siteKey: SITE_KEY,
      },
    })
    expect(web.statusCode, web.body).toBe(201)

    const a = await leadsOf(B.harbourA)
    expect(a).toEqual(expect.arrayContaining([
      { channel: 'phone', request: 'Phone request: quote for a repair.' },
      { channel: 'chat', request: 'Web request: quote for a repair.' },
    ]))
    const b = await leadsOf(B.harbourB)
    expect(b).toHaveLength(beforeB)
    expect(b.map((l) => l.request)).not.toContain('Web request: quote for a repair.')
    expect(b.map((l) => l.request)).not.toContain('Phone request: quote for a repair.')
  })
})
