import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createDb, migrate, seed, IDS } from '@pulse/db'
import { errorResponseSchema, inquiryResponseSchema, nextBusinessDay, todayIn } from '@pulse/shared'
import { buildApp } from '../src/app.js'

let db
let app
const PULSE = IDS.businesses.pulse

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  // A high limit here; the rate-limit test builds its own app with a low one.
  app = buildApp({ db, inquiryBusinessId: PULSE, inquiryRateLimit: { max: 1000, timeWindow: '1 minute' } })
  await app.ready()
}, 60_000)
afterAll(async () => {
  await app?.close()
  await db?.close()
})

let n = 0
const inquiry = (overrides = {}) => {
  n++
  return {
    name: 'Ada Fern',
    email: `ada${n}@example.test`,
    request: `Please call me about the receptionist (${n}).`,
    consent: true,
    website: '',
    idempotencyKey: crypto.randomUUID(),
    ...overrides,
  }
}
const post = (body, headers = {}) =>
  app.inject({ method: 'POST', url: '/api/inquiries', payload: body, headers: { 'content-type': 'application/json', ...headers } })
const leadCount = async () => (await db.query('select count(*)::int as n from leads')).rows[0].n

describe('POST /api/inquiries', () => {
  it('creates one lead in the Pulse sales business, due the next business day', async () => {
    const before = await leadCount()
    const res = await post(inquiry({ package: 'ai_receptionist', businessName: 'Fern Dental', phone: '+1 555 010 2222' }))
    expect(res.statusCode).toBe(201)
    const { leadId, reference } = inquiryResponseSchema.parse(res.json())
    expect(reference).toMatch(/^PL-\d{6}$/)
    expect(await leadCount()).toBe(before + 1)

    const { rows } = await db.query('select * from leads where id = $1', [leadId])
    const lead = rows[0]
    expect(lead).toMatchObject({
      business_id: PULSE,
      channel: 'web_form',
      status: 'new',
      contact_name: 'Ada Fern',
      contact_phone: '+1 555 010 2222',
      next_action: 'Discuss package: ai_receptionist',
      owner_id: null,
    })
    expect(lead.request).toMatch(/Business: Fern Dental$/)
    const due = lead.due_date instanceof Date ? lead.due_date.toISOString().slice(0, 10) : String(lead.due_date).slice(0, 10)
    expect(due).toBe(nextBusinessDay(todayIn('America/Toronto')))

    const log = await db.query(`select action, details from activity_log where entity_id = $1`, [leadId])
    expect(log.rows).toEqual([{ action: 'lead.created', details: { channel: 'web_form', package: 'ai_receptionist' } }])
  })

  it('marks a complaint as one, in the request and the next action', async () => {
    const res = await post(inquiry({ complaintTopic: 'Billing', request: 'I was charged twice.', businessName: 'Fern Dental' }))
    expect(res.statusCode).toBe(201)
    const { rows } = await db.query('select request, next_action, channel from leads where id = $1', [res.json().leadId])
    expect(rows[0]).toEqual({ request: 'Complaint (Billing): I was charged twice.\n\nBusiness: Fern Dental', next_action: 'Reply to complaint', channel: 'web_form' })
    expect((await post(inquiry({ complaintTopic: 'Nonsense' }))).statusCode).toBe(422)
  })

  it('returns the first result with 200 for a repeated idempotency key, making no second lead', async () => {
    const body = inquiry()
    const first = await post(body)
    const before = await leadCount()
    const again = await post(body)
    expect(first.statusCode).toBe(201)
    expect(again.statusCode).toBe(200)
    expect(again.json()).toEqual(first.json())
    expect(await leadCount()).toBe(before)
  })

  it('treats the same contact and request with a new key as a duplicate', async () => {
    const body = inquiry()
    const first = await post(body)
    const before = await leadCount()
    const again = await post({ ...body, idempotencyKey: crypto.randomUUID() })
    expect(again.statusCode).toBe(200)
    expect(again.json().reference).toBe(first.json().reference)
    expect(await leadCount()).toBe(before)
  })

  it('makes one lead when the same submission arrives twice at once', async () => {
    const body = inquiry()
    const before = await leadCount()
    const [a, b] = await Promise.all([post(body), post(body)])
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 201])
    expect(a.json().reference).toBe(b.json().reference)
    expect(await leadCount()).toBe(before + 1)
  })

  it('returns 422 with the spec 9 messages and stores nothing', async () => {
    const before = await leadCount()
    const res = await post(inquiry({ name: 'A', email: '', consent: false, request: '' }))
    expect(res.statusCode).toBe(422)
    const body = errorResponseSchema.parse(res.json())
    expect(body.error.fieldErrors).toEqual({
      name: ['Enter your name.'],
      request: ['Tell us what you need.'],
      consent: ['Tick the box so we can contact you.'],
      email: ['Enter an email or phone number.'],
    })
    expect(await leadCount()).toBe(before)
  })

  it('requires an idempotency key', async () => {
    const { idempotencyKey: _ignored, ...body } = inquiry()
    const res = await post(body)
    expect(res.statusCode).toBe(422)
    expect(res.json().error.fieldErrors).toHaveProperty('idempotencyKey')
  })

  it('silently drops spam-trap submissions', async () => {
    const before = await leadCount()
    const res = await post(inquiry({ website: 'http://spam.example' }))
    expect(res.statusCode).toBe(201)
    expect(await leadCount()).toBe(before)
  })

  it('accepts only JSON, and rejects malformed and oversized bodies in the error shape', async () => {
    const form = await app.inject({ method: 'POST', url: '/api/inquiries', payload: 'name=x', headers: { 'content-type': 'application/x-www-form-urlencoded' } })
    expect(form.statusCode).toBe(415)
    expect(errorResponseSchema.parse(form.json()).error.code).toBe('unsupported_media_type')

    const broken = await app.inject({ method: 'POST', url: '/api/inquiries', payload: '{"name":', headers: { 'content-type': 'application/json' } })
    expect(broken.statusCode).toBe(400)
    errorResponseSchema.parse(broken.json())

    const huge = await post(inquiry({ request: 'x'.repeat(20_000) }))
    expect(huge.statusCode).toBe(413)
    errorResponseSchema.parse(huge.json())
  })

  it('rate limits per IP with a 429 in the error shape', async () => {
    const limited = buildApp({ db, inquiryBusinessId: PULSE, inquiryRateLimit: { max: 2, timeWindow: '1 minute' } })
    await limited.ready()
    const send = (ip) =>
      limited.inject({ method: 'POST', url: '/api/inquiries', payload: inquiry(), headers: { 'content-type': 'application/json' }, remoteAddress: ip })
    expect((await send('10.0.0.1')).statusCode).toBe(201)
    expect((await send('10.0.0.1')).statusCode).toBe(201)
    const third = await send('10.0.0.1')
    expect(third.statusCode).toBe(429)
    expect(errorResponseSchema.parse(third.json()).error.code).toBe('slow_down')
    expect((await send('10.0.0.2')).statusCode).toBe(201) // other visitors unaffected
    await limited.close()
  })
})

describe('errors', () => {
  it('answers unknown API routes with 404 in the error shape', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/nope' })
    expect(res.statusCode).toBe(404)
    expect(errorResponseSchema.parse(res.json()).error.code).toBe('not_found')
  })
})

it('accepts a Business GrowthOS offer as the package', async () => {
  const res = await post(inquiry({ package: 'growth_pilot' }))
  expect(res.statusCode).toBe(201)
  const { rows } = await db.query('select next_action from leads where id = $1', [res.json().leadId])
  expect(rows[0].next_action).toBe('Discuss package: growth_pilot')
})
