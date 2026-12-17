import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { createDb, migrate, seed, IDS } from '@pulse/db'
import { createWhatsAppSimulator } from '@pulse/whatsapp'
import { buildApp } from '../src/app.js'

// Plan Section 12, step 7: handing a WhatsApp customer to the team. Staff are alerted when a customer
// needs a person (at most once an hour per chat), a customer can ask for a person, and staff writing
// from the business phone pauses the assistant; each shows on the lead's history.

const SECRET = 'whatsapp-handoff-secret-0123456789'
const NUMBER = '15550100500'
let db
let app
let clock = Date.parse('2026-12-17T15:00:00Z')
let n = 0
const phone = () => `1555039${String(++n).padStart(4, '0')}`

const sim = () =>
  createWhatsAppSimulator({
    secret: SECRET,
    businessNumber: NUMBER,
    now: () => clock,
    deliver: async (body, headers) => {
      const res = await app.inject({ method: 'POST', url: '/api/whatsapp/events', payload: body, headers })
      return { status: res.statusCode, json: res.json() }
    },
  })
const leadOf = async (p) => (await db.query(`select * from leads where contact_phone = $1`, [`+${p}`])).rows[0]
const alertsFor = async (leadId) => (await db.query(`select kind, count(*)::int as n from notifications where lead_id = $1 group by kind order by kind`, [leadId])).rows
const historyOf = async (leadId) => (await db.query(`select action, details from activity_log where entity_id = $1 order by id`, [leadId])).rows

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  await db.query(`insert into channels (business_id, kind, phone_number) values ($1, 'whatsapp', $2)`, [IDS.businesses.harbourA, NUMBER])
  app = buildApp({ db, autoDeliver: false, now: () => clock, whatsappSecret: SECRET, notificationSender: { name: 'test', send: async () => {} } })
  await app.ready()
}, 60_000)
afterAll(async () => {
  await app?.close()
  await db?.close()
})
beforeEach(() => {
  clock += 3 * 60 * 60_000
})

describe('handoff', () => {
  it('alerts staff once for a new lead, again when the customer is back with a new question, never in a burst', async () => {
    const s = sim()
    const p = phone()
    s.phone(p, 'Ana').says('Do you clean carpets?')
    await s.settle()
    const lead = await leadOf(p)
    expect(await alertsFor(lead.id)).toEqual(expect.arrayContaining([{ kind: 'lead.new', n: expect.any(Number) }]))

    s.phone(p, 'Ana').says('And do you do windows?')
    await s.settle()
    expect((await alertsFor(lead.id)).find((a) => a.kind === 'lead.waiting')).toBeUndefined() // same hour: no second alert

    clock += 2 * 60 * 60_000
    s.phone(p, 'Ana').says('Any news about the carpets?')
    await s.settle()
    expect((await alertsFor(lead.id)).find((a) => a.kind === 'lead.waiting')).toMatchObject({ n: expect.any(Number) })
    const handoffs = (await historyOf(lead.id)).filter((h) => h.action === 'whatsapp.handoff')
    expect(handoffs).toHaveLength(2)
    expect(handoffs[0].details).toEqual({ reason: 'handoff' })
  })

  it('does not alert anyone for a question the approved answers cover', async () => {
    const s = sim()
    const p = phone()
    s.phone(p, 'Ben').says('What are your hours?')
    await s.settle()
    expect(s.inbox(p)).toEqual(['We are open Monday to Friday, 9 am to 5 pm.'])
    expect(await leadOf(p)).toBeUndefined()
  })

  it('a customer can ask for a person: the team is told and the assistant goes quiet for an hour', async () => {
    const s = sim()
    const p = phone()
    s.phone(p, 'Cleo').says('Can I talk to a real person please')
    await s.settle()
    expect(s.inbox(p)).toEqual(['Sure, I’ll ask a team member to reply to you here.'])
    const lead = await leadOf(p)
    expect(lead.request).toBe('Can I talk to a real person please')
    expect((await historyOf(lead.id)).map((h) => h.action)).toEqual(['lead.created', 'whatsapp.handoff'])

    s.phone(p, 'Cleo').says('hello?')
    await s.settle()
    expect(s.inbox(p)).toHaveLength(1) // quiet while waiting for the team
    expect((await leadOf(p)).request).toBe('Can I talk to a real person please\nhello?')

    clock += 61 * 60_000
    s.phone(p, 'Cleo').says('What are your hours?')
    await s.settle()
    expect(s.inbox(p).at(-1)).toBe('We are open Monday to Friday, 9 am to 5 pm.')
  })

  it('asks for a person in French', async () => {
    const s = sim()
    const [a, b] = [phone(), phone()]
    s.phone(a, 'Élise').says('Je voudrais parler à quelqu’un de l’équipe') // a phone's curly apostrophe
    s.phone(b, 'Élise').says("Je voudrais parler à quelqu'un")
    await s.settle()
    expect(s.inbox(a)).toEqual(['Bien sûr, je demande à un membre de l’équipe de vous répondre ici.'])
    expect(s.inbox(b)).toEqual(['Bien sûr, je demande à un membre de l’équipe de vous répondre ici.'])
  })

  it('staff writing from the business phone pauses the assistant, once on the lead history', async () => {
    const s = sim()
    const p = phone()
    s.phone(p, 'Dev').says('Do you clean boats?')
    await s.settle()
    s.staffWrites(p)
    await s.settle()
    s.staffWrites(p)
    await s.settle()
    const lead = await leadOf(p)
    const replied = (await historyOf(lead.id)).filter((h) => h.action === 'whatsapp.staff_replied')
    expect(replied).toEqual([{ action: 'whatsapp.staff_replied', details: { minutes: 60 } }])
    s.phone(p, 'Dev').says('Thanks!')
    await s.settle()
    expect(s.inbox(p)).toHaveLength(1)
  })

  it('tells staff when a customer is waiting because the assistant reached its limit', async () => {
    await db.query(`update channels set monthly_limit = 0 where phone_number = $1`, [NUMBER])
    const s = sim()
    const p = phone()
    s.phone(p, 'Eve').says('Hello, I need a quote')
    await s.settle()
    const lead = await leadOf(p)
    expect((await historyOf(lead.id)).find((h) => h.action === 'whatsapp.handoff').details).toEqual({ reason: 'limit' })
    await db.query(`update channels set monthly_limit = null where phone_number = $1`, [NUMBER])
  })
})
