import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createDb, migrate, seed, IDS } from '@pulse/db'
import { CHAT_REPLIES_PER_SESSION, chatResponseSchema, widgetConfigSchema } from '@pulse/shared'
import { buildApp } from '../src/app.js'
import { createBrokenChatProvider } from '../src/chat.js'
import { frameAncestors } from '../src/routes/widget.js'

// Section 8 "done when": acceptance tests 4 (11th message after 10 replies: contact form, no AI
// reply), 5 (monthly cap or a broken AI service: fallback form) and 6 (unknown, price or
// availability question: handoff, nothing invented). Plus the domain check and server counting.

const SITE_KEY = 'pk_demo_maple_7f3a2c91' // Maple Grove: allows maplegrove.test and localhost
const CAP_KEY = 'pk_test_cap_00000001' // added below on Harbour Business B, limit 5 sessions
let db
let app
let widgetDir

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  await db.query(
    `insert into channels (business_id, kind, state, monthly_limit, site_key, allowed_domains)
     values ($1, 'web_chat', 'on', 5, $2, '{harbour.test}')`,
    [IDS.businesses.harbourB, CAP_KEY],
  )
  // Stand-in widget build, so these tests don't depend on `npm run build`.
  widgetDir = await mkdtemp(path.join(tmpdir(), 'pulse-widget-'))
  await mkdir(path.join(widgetDir, 'assets'))
  await writeFile(path.join(widgetDir, 'frame.html'), '<!doctype html><title>Chat</title>')
  await writeFile(path.join(widgetDir, 'widget.js'), 'console.log("loader")')
  await writeFile(path.join(widgetDir, 'assets', 'frame-abc123.js'), 'console.log("frame")')
  app = buildApp({ db, autoDeliver: false, widgetDir, chatRateLimit: { max: 10_000, timeWindow: '1 minute' }, inquiryRateLimit: { max: 1000, timeWindow: '1 minute' } })
  await app.ready()
}, 60_000)
afterAll(async () => {
  await app?.close()
  await db?.close()
})

const chat = (body, { target = app, headers = {} } = {}) => target.inject({ method: 'POST', url: '/api/chat', payload: { siteKey: SITE_KEY, ...body }, headers })
const say = async (sessionId, message, opts) => {
  const res = await chat({ sessionId, message }, opts)
  expect(res.statusCode, res.body).toBe(200)
  return chatResponseSchema.parse(res.json())
}
const one = async (sql, params) => (await db.query(sql, params)).rows[0]

describe('GET /api/widget/config', () => {
  it('returns the business name, an AI greeting and the channel state', async () => {
    const res = await app.inject({ url: `/api/widget/config?siteKey=${SITE_KEY}` })
    expect(res.statusCode).toBe(200)
    const body = widgetConfigSchema.parse(res.json())
    expect(body).toMatchObject({ businessName: 'Maple Grove Realty', state: 'on' })
    expect(body.greeting).toMatch(/AI assistant/)
  })

  it('answers 404 for an unknown site key', async () => {
    expect((await app.inject({ url: '/api/widget/config?siteKey=pk_nobody_000000' })).statusCode).toBe(404)
    expect((await app.inject({ url: '/api/widget/config' })).statusCode).toBe(404)
  })
})

describe('domain check: the iframe page', () => {
  it("lists only the channel's allowed domains as frame ancestors", async () => {
    const res = await app.inject({ url: `/widget/frame?siteKey=${SITE_KEY}` })
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toContain('text/html')
    const csp = res.headers['content-security-policy']
    expect(csp).toContain('frame-ancestors https://maplegrove.test https://*.maplegrove.test localhost:*;')
    expect(csp).toContain("connect-src 'self'")
    expect(res.headers['cache-control']).toBe('no-store')
    expect(frameAncestors([])).toBe("'none'")
  })

  it('refuses to load for another site, and allows the client site and subdomains', async () => {
    const frame = (referer) => app.inject({ url: `/widget/frame?siteKey=${SITE_KEY}`, headers: { referer } })
    expect((await frame('https://evil.test/page')).statusCode).toBe(404)
    expect((await frame('https://maplegrove.test.evil.test/')).statusCode).toBe(404)
    expect((await frame('https://maplegrove.test/listings')).statusCode).toBe(200)
    expect((await frame('https://www.maplegrove.test/')).statusCode).toBe(200)
    expect((await app.inject({ url: '/widget/frame?siteKey=pk_nobody_000000' })).statusCode).toBe(404)
  })

  it('serves the loader to any site and refuses odd asset names', async () => {
    const loader = await app.inject({ url: '/widget.js' })
    expect(loader.statusCode).toBe(200)
    expect(loader.headers['content-type']).toContain('text/javascript')
    expect(loader.headers['access-control-allow-origin']).toBe('*')
    expect((await app.inject({ url: '/widget/assets/frame-abc123.js' })).statusCode).toBe(200)
    expect((await app.inject({ url: '/widget/assets/..%2Fframe.html' })).statusCode).toBe(404)
    expect((await app.inject({ url: '/widget/assets/secret.env' })).statusCode).toBe(404)
  })
})

describe('POST /api/chat', () => {
  it('answers from the approved FAQs and counts the reply', async () => {
    const res = await say(crypto.randomUUID(), 'What are your hours?')
    expect(res).toEqual({ reply: 'We are open Monday to Friday, 9 am to 5 pm.', repliesLeft: 9, state: 'ok' })
  })

  it('acceptance 6: unknown, price and availability questions are handed to a person, with nothing invented', async () => {
    const sessionId = crypto.randomUUID()
    for (const question of ['Do you have a swimming pool?', 'How much is your commission?', 'Is the house on Elm Street available on Saturday?', 'Should I invest in a condo?']) {
      const res = await say(sessionId, question)
      expect(res, question).toEqual({ reply: null, repliesLeft: CHAT_REPLIES_PER_SESSION, state: 'handoff' })
    }
    const { replies } = await one('select replies from chat_sessions where id = $1', [sessionId])
    expect(replies).toBe(0)
  })

  it('acceptance 4: after 10 replies the 11th message gets the contact form and no AI reply, even after a refresh', async () => {
    const sessionId = crypto.randomUUID()
    for (let i = 1; i <= 10; i++) {
      const res = await say(sessionId, 'What are your hours?')
      expect(res.state).toBe('ok')
      expect(res.repliesLeft).toBe(10 - i)
    }
    // A refresh keeps the session id (sessionStorage), and the count lives on the server.
    expect(await say(sessionId, 'What are your hours?')).toEqual({ reply: null, repliesLeft: 0, state: 'handoff' })
    expect(await say(sessionId, 'How do I request a callback?')).toEqual({ reply: null, repliesLeft: 0, state: 'handoff' })
    const { n } = await one(`select count(*)::int as n from usage_events where kind = 'ai_reply' and session_id = $1`, [sessionId])
    expect(n).toBe(10)
  })

  it('never passes 10 replies when messages arrive at the same time', async () => {
    const sessionId = crypto.randomUUID()
    await say(sessionId, 'What are your hours?')
    const results = await Promise.all(Array.from({ length: 15 }, () => say(sessionId, 'What are your hours?')))
    expect(results.filter((r) => r.state === 'ok')).toHaveLength(9)
    const { replies } = await one('select replies from chat_sessions where id = $1', [sessionId])
    expect(replies).toBe(10)
  })

  it('counts one chat session per session id against the monthly allowance', async () => {
    const count = async () => (await one(`select count(*)::int as n from usage_events where kind = 'chat_session' and business_id = $1`, [IDS.businesses.maple])).n
    const before = await count()
    const sessionId = crypto.randomUUID()
    await say(sessionId, 'What are your hours?')
    await say(sessionId, 'Do you help sellers?')
    expect(await count()).toBe(before + 1)
  })

  it('acceptance 5: at the monthly cap new chats get the fallback form, logged once', async () => {
    const opts = {}
    const sessions = []
    for (let i = 0; i < 5; i++) {
      const id = crypto.randomUUID()
      sessions.push(id)
      const res = await chat({ siteKey: CAP_KEY, sessionId: id, message: 'What are your hours?' }, opts)
      expect(res.json().state).toBe('ok')
    }
    const warning = await one(`select level, details from activity_log where business_id = $1 and action = 'usage.warning' and details->>'kind' = 'chat_session'`, [IDS.businesses.harbourB])
    expect(warning).toMatchObject({ level: 'warning', details: { used: 4, limit: 5 } })

    for (let i = 0; i < 2; i++) {
      const res = await chat({ siteKey: CAP_KEY, sessionId: crypto.randomUUID(), message: 'What are your hours?' })
      expect(res.json()).toEqual({ reply: null, repliesLeft: 0, state: 'fallback' })
    }
    const { n } = await one(`select count(*)::int as n from activity_log where business_id = $1 and action = 'usage.cap_reached'`, [IDS.businesses.harbourB])
    expect(n).toBe(1)
    // A chat that had already started keeps its replies.
    expect((await chat({ siteKey: CAP_KEY, sessionId: sessions[0], message: 'What are your hours?' })).json().state).toBe('ok')
  })

  it('acceptance 5: when the answer service fails, the visitor gets the fallback form and it is logged', async () => {
    const broken = buildApp({ db, autoDeliver: false, widgetDir, chatProvider: createBrokenChatProvider() })
    await broken.ready()
    try {
      const res = await say(crypto.randomUUID(), 'What are your hours?', { target: broken })
      expect(res).toEqual({ reply: null, repliesLeft: 0, state: 'fallback' })
      const log = await one(`select level, details from activity_log where action = 'chat.fallback' order by id desc limit 1`)
      expect(log).toEqual({ level: 'warning', details: { reason: 'service_failure', provider: 'broken' } })
    } finally {
      await broken.close()
    }
  })

  it('gives the fallback form when the channel is off or the account is suspended', async () => {
    const { id } = await one(`select id from channels where site_key = $1`, [SITE_KEY])
    await db.query(`update channels set state = 'off' where id = $1`, [id])
    expect((await say(crypto.randomUUID(), 'What are your hours?')).state).toBe('fallback')
    expect((await app.inject({ url: `/api/widget/config?siteKey=${SITE_KEY}` })).json().state).toBe('off')
    await db.query(`update channels set state = 'on' where id = $1`, [id])

    await db.query(`update tenants set status = 'suspended' where id = $1`, [IDS.tenants.maple])
    expect((await say(crypto.randomUUID(), 'What are your hours?')).state).toBe('fallback')
    await db.query(`update tenants set status = 'active' where id = $1`, [IDS.tenants.maple])
    expect((await say(crypto.randomUUID(), 'What are your hours?')).state).toBe('ok')
  })

  it('refuses unknown keys, bad input and posts from other sites', async () => {
    expect((await chat({ siteKey: 'pk_nobody_000000', sessionId: crypto.randomUUID(), message: 'Hi' })).statusCode).toBe(404)
    expect((await chat({ sessionId: 'not-a-uuid', message: 'Hi' })).statusCode).toBe(422)
    expect((await chat({ sessionId: crypto.randomUUID(), message: 'x'.repeat(501) })).statusCode).toBe(422)
    const crossSite = await chat({ sessionId: crypto.randomUUID(), message: 'Hi' }, { headers: { origin: 'https://evil.test' } })
    expect(crossSite.statusCode).toBe(403)
  })
})

describe('contact form from the widget', () => {
  const form = (overrides = {}) => ({
    name: 'Robin Park',
    email: 'robin@example.test',
    request: 'Can someone call me about selling my house?',
    consent: true,
    website: '',
    idempotencyKey: crypto.randomUUID(),
    siteKey: SITE_KEY,
    ...overrides,
  })

  it("creates a chat lead for the site key's business and alerts its staff", async () => {
    const res = await app.inject({ method: 'POST', url: '/api/inquiries', payload: form() })
    expect(res.statusCode, res.body).toBe(201)
    const lead = await one('select business_id, channel, next_action from leads where id = $1', [res.json().leadId])
    expect(lead).toEqual({ business_id: IDS.businesses.maple, channel: 'chat', next_action: 'Reply to chat request' })
    const { n } = await one(`select count(*)::int as n from notifications where lead_id = $1 and kind = 'lead.new'`, [res.json().leadId])
    expect(n).toBeGreaterThan(0)
  })

  it('makes one lead per submission, and refuses an unknown site key', async () => {
    const body = form()
    const first = await app.inject({ method: 'POST', url: '/api/inquiries', payload: body })
    const again = await app.inject({ method: 'POST', url: '/api/inquiries', payload: body })
    expect(again.statusCode).toBe(200)
    expect(again.json().leadId).toBe(first.json().leadId)
    expect((await app.inject({ method: 'POST', url: '/api/inquiries', payload: form({ siteKey: 'pk_nobody_000000' }) })).statusCode).toBe(404)
  })
})
