import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { createDb, migrate, seed, IDS } from '@pulse/db'
import { createWhatsAppSimulator, signEvent, SIGNATURE_HEADER } from '@pulse/whatsapp'
import { buildApp } from '../src/app.js'
import { nameFrom, guessLanguage } from '../src/whatsapp/rulesAgent.js'

// Plan Section 12, steps 1-3: the gateway simulator talks to the real API route and database.
// WhatsApp messages reach the right business, make a lead in the lead tracker and keep it updated;
// repeats change nothing; staff writing pauses the agent; the monthly limit holds.

const SECRET = 'whatsapp-test-secret-0123456789'
const NUMBER = '15550100300' // Harbour Business A's WhatsApp
const B = IDS.businesses

let db
let app
let clock = Date.parse('2026-12-17T15:00:00Z')
const sent = []
let n = 0

const freshPhone = () => `1555019${String(++n).padStart(4, '0')}`

const simulator = (extra = {}) =>
  createWhatsAppSimulator({
    secret: SECRET,
    businessNumber: NUMBER,
    now: () => clock,
    deliver: async (body, headers) => {
      const res = await app.inject({ method: 'POST', url: '/api/whatsapp/events', payload: body, headers })
      return { status: res.statusCode, json: res.json() }
    },
    ...extra,
  })

const leadFor = async (phone) => (await db.query(`select * from leads where contact_phone = $1`, [`+${phone}`])).rows

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  await db.query(`insert into channels (business_id, kind, phone_number, monthly_limit) values ($1, 'whatsapp', $2, null)`, [B.harbourA, NUMBER])
  app = buildApp({
    db,
    autoDeliver: false,
    now: () => clock,
    whatsappSecret: SECRET,
    notificationSender: { name: 'test', send: async (m) => void sent.push(m) },
  })
  await app.ready()
}, 60_000)
afterAll(async () => {
  await app?.close()
  await db?.close()
})
beforeEach(() => {
  clock += 30 * 60_000
})

describe('whatsapp events', () => {
  it('refuses unsigned events, and says so when not set up', async () => {
    const body = JSON.stringify({ id: 'x', type: 'connection', channelNumber: NUMBER, status: 'connected', at: new Date(clock).toISOString() })
    const res = await app.inject({ method: 'POST', url: '/api/whatsapp/events', payload: body, headers: { 'content-type': 'application/json' } })
    expect(res.statusCode).toBe(401)
    const bad = await app.inject({ method: 'POST', url: '/api/whatsapp/events', payload: body, headers: { 'content-type': 'application/json', [SIGNATURE_HEADER]: signEvent('wrong-secret-0123456789', body, { now: clock }) } })
    expect(bad.statusCode).toBe(401)

    const off = buildApp({ db, autoDeliver: false })
    const res2 = await off.inject({ method: 'POST', url: '/api/whatsapp/events', payload: body, headers: { 'content-type': 'application/json' } })
    expect(res2.statusCode).toBe(503)
    await off.close()
  })

  it('ignores a number no business owns', async () => {
    const sim = createWhatsAppSimulator({
      secret: SECRET,
      businessNumber: '15550100399',
      now: () => clock,
      deliver: async (body, headers) => {
        const res = await app.inject({ method: 'POST', url: '/api/whatsapp/events', payload: body, headers })
        return { status: res.statusCode, json: res.json() }
      },
    })
    const phone = freshPhone()
    sim.phone(phone).says('hello')
    await sim.settle()
    expect(sim.inbox(phone)).toEqual([])
    expect(await leadFor(phone)).toEqual([])
  })

  it('makes a WhatsApp lead for the business from the first message, and updates it with the name', async () => {
    const sim = simulator()
    const phone = freshPhone()
    sim.phone(phone).says('Do you clean ovens? I need one done Friday.')
    await sim.settle()
    expect(sim.inbox(phone)).toEqual(['Good question. I’ll pass it to the team and they’ll reply here. What name should they use?'])

    let [lead] = await leadFor(phone)
    expect(lead).toMatchObject({ business_id: B.harbourA, channel: 'whatsapp', status: 'new', request: 'Do you clean ovens? I need one done Friday.', next_action: 'Reply on WhatsApp' })
    expect(lead.contact_name).toBe(`WhatsApp +${phone}`)
    expect(lead.due_date).not.toBeNull()

    sim.phone(phone).says("I'm dana lee")
    await sim.settle()
    expect(sim.inbox(phone).at(-1)).toBe('Thanks, Dana! The team will reply here as soon as they can.')
    ;[lead] = await leadFor(phone)
    expect(lead.contact_name).toBe('Dana Lee')
    expect(lead.version).toBe(2)

    sim.phone(phone).says('Also the fridge please')
    await sim.settle()
    ;[lead] = await leadFor(phone)
    expect(lead.request).toBe('Do you clean ovens? I need one done Friday.\nAlso the fridge please')
    expect(await leadFor(phone)).toHaveLength(1) // updated, never a second lead

    // Staff got the usual new-lead alert, and the history names fields, never values.
    const { rows: alerts } = await db.query(`select kind from notifications where lead_id = $1`, [lead.id])
    expect(alerts.map((a) => a.kind)).toContain('lead.new')
    const { rows: log } = await db.query(`select action, details from activity_log where entity_id = $1 order by id`, [lead.id])
    // Created, the team told it needs them, then the name and the extra detail (field names only).
    expect(log.map((l) => l.action)).toEqual(['lead.created', 'whatsapp.handoff', 'whatsapp.lead_updated', 'whatsapp.lead_updated'])
    expect(log.filter((l) => l.action === 'whatsapp.lead_updated').map((l) => l.details.fields)).toEqual([['name'], ['request']])
    expect(JSON.stringify(log)).not.toContain('Dana')

    // The whole chat is kept for the lead page.
    const { rows: msgs } = await db.query(
      `select m.direction, m.sender from wa_messages m join wa_conversations c on c.id = m.conversation_id where c.lead_id = $1 order by m.id`,
      [lead.id],
    )
    expect(msgs.map((m) => `${m.direction}:${m.sender}`)).toEqual(['in:customer', 'out:agent', 'in:customer', 'out:agent', 'in:customer', 'out:agent'])
  })

  it('uses the WhatsApp name when there is one, and answers in French', async () => {
    const sim = simulator()
    const phone = freshPhone()
    sim.phone(phone, 'Marie Tremblay').says('Bonjour, combien pour un nettoyage complet ?')
    await sim.settle()
    expect(sim.inbox(phone)).toEqual(['Bonne question. Je la transmets à l’équipe, qui vous répondra ici.'])
    const [lead] = await leadFor(phone)
    expect(lead.contact_name).toBe('Marie Tremblay')
    const { rows } = await db.query(`select language from wa_conversations where lead_id = $1`, [lead.id])
    expect(rows[0].language).toBe('fr')
  })

  it('answers a repeated event once, and keeps two phones apart', async () => {
    const sim = simulator()
    const a = freshPhone()
    const b = freshPhone()
    sim.phone(a, 'Ana').says('Price for windows?')
    sim.phone(b, 'Ben').says('What are your hours?')
    await sim.settle()
    expect(sim.inbox(a)).toEqual(['Good question. I’ll pass it to the team and they’ll reply here.'])
    expect(sim.inbox(b)).toEqual(['We are open Monday to Friday, 9 am to 5 pm.']) // answered from the approved FAQs
    expect((await leadFor(a))[0].request).toBe('Price for windows?')
    expect(await leadFor(b)).toEqual([]) // an answered question needs no lead

    // The gateway retries the same event: same answer, nothing saved twice.
    const body = JSON.stringify({ id: 'wa:repeat-1', type: 'message', channelNumber: NUMBER, from: a, at: new Date(clock).toISOString(), parts: [{ id: 'r1', kind: 'text', text: 'one more thing' }] })
    const post = () => app.inject({ method: 'POST', url: '/api/whatsapp/events', payload: body, headers: { 'content-type': 'application/json', [SIGNATURE_HEADER]: signEvent(SECRET, body, { now: clock }) } })
    const first = (await post()).json()
    const again = (await post()).json()
    expect(again).toEqual({ ...first, duplicate: true })
    const { rows } = await db.query(`select count(*)::int as n from wa_messages m join wa_conversations c on c.id = m.conversation_id where c.customer_phone = $1 and m.direction = 'in'`, [a])
    expect(rows[0].n).toBe(2)
  })

  it('goes quiet while staff answer from the business phone, but still updates the lead', async () => {
    const sim = simulator()
    const phone = freshPhone()
    sim.phone(phone, 'Cara').says('Can someone call me?')
    await sim.settle()
    expect(sim.staffWrites(phone)).toBe('staff')
    await sim.settle()
    sim.phone(phone, 'Cara').says('My number is this one')
    await sim.settle()
    expect(sim.inbox(phone)).toHaveLength(1) // only the first answer
    expect((await leadFor(phone))[0].request).toBe('Can someone call me?\nMy number is this one')

    clock += 61 * 60_000 // the pause ends after an hour
    sim.phone(phone, 'Cara').says('Hello again')
    await sim.settle()
    expect(sim.inbox(phone)).toHaveLength(2)
  })

  it('asks for text when it gets a photo', async () => {
    const sim = simulator()
    const phone = freshPhone()
    sim.phone(phone).sendsPhoto()
    await sim.settle()
    expect(sim.inbox(phone)).toEqual(['Thanks! I can only read text and voice notes. Could you type your question?'])
    expect(await leadFor(phone)).toEqual([])
  })

  it('counts one conversation per customer per day, warns at 80% and stops at the cap', async () => {
    await db.query(`update channels set monthly_limit = (select count(*)::int + 2 from usage_events where business_id = $1 and kind = 'wa_conversation') where kind = 'whatsapp'`, [B.harbourA])
    const sim = simulator()
    const [p1, p2, p3] = [freshPhone(), freshPhone(), freshPhone()]
    sim.phone(p1, 'One').says('first')
    sim.phone(p1, 'One').says('same conversation')
    await sim.settle()
    sim.phone(p2, 'Two').says('second')
    await sim.settle()
    const warnings = (await db.query(`select action from activity_log where business_id = $1 and action like 'usage.%' and details->>'kind' = 'wa_conversation'`, [B.harbourA])).rows.map((r) => r.action)
    expect(warnings).toEqual(expect.arrayContaining(['usage.warning', 'usage.cap_reached']))

    sim.phone(p3, 'Three').says('over the limit')
    await sim.settle()
    expect(sim.inbox(p3)).toEqual(['Thanks for your message. The team will reply here as soon as they can.'])
    expect((await leadFor(p3))[0].request).toBe('over the limit') // the lead is still saved
    sim.phone(p3, 'Three').says('hello?')
    await sim.settle()
    expect(sim.inbox(p3)).toHaveLength(1) // one notice, not one per message
    await db.query(`update channels set monthly_limit = null where kind = 'whatsapp'`)
  })

  it('records the link status for the dashboard', async () => {
    const sim = simulator()
    await sim.gateway.connection('needs_relink')
    const { rows } = await db.query(`select link_status, link_seen_at from channels where kind = 'whatsapp'`)
    expect(rows[0].link_status).toBe('needs_relink')
    expect(rows[0].link_seen_at).not.toBeNull()
    await sim.gateway.connection('connected')
    expect((await db.query(`select link_status from channels where kind = 'whatsapp'`)).rows[0].link_status).toBe('connected')
  })
})

describe('rules-only reading', () => {
  it('reads names and guesses the language', () => {
    expect(nameFrom("I'm dana lee")).toBe('Dana Lee')
    expect(nameFrom("je m'appelle Élodie")).toBe('Élodie')
    expect(nameFrom('call me at 555 0100')).toBeNull()
    expect(nameFrom('I would like to know about your prices for next week please')).toBeNull()
    expect(guessLanguage('Bonjour, je voudrais un prix')).toBe('fr')
    expect(guessLanguage('Hello, price please')).toBe('en')
  })
})
