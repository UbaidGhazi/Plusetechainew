import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createDb, migrate, seed, IDS } from '@pulse/db'
import { createWhatsAppSimulator } from '@pulse/whatsapp'
import { buildApp } from '../src/app.js'
import { ensureLocalSiteKnowledge } from '../src/agent/knowledge.js'
import { nameIn } from '../src/agent/graph.js'

// Deskavo's own WhatsApp number: the website agent answers (about Deskavo, demos), and each customer
// is one WhatsApp lead in the dashboard; a demo request goes onto that lead, not a second one.

const SECRET = 'whatsapp-site-secret-0123456789'
const NUMBER = '15550100777'
const CUSTOMER = '15550109321'
const PULSE = IDS.businesses.pulse
let db
let app

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  app = buildApp({ db, inquiryBusinessId: PULSE, autoDeliver: false, whatsappSecret: SECRET })
  await app.ready()
  await ensureLocalSiteKnowledge(app.agentKnowledge, PULSE)
  await db.query(`insert into channels (business_id, kind, state, monthly_limit, phone_number) values ($1, 'whatsapp', 'on', 300, $2)`, [PULSE, NUMBER])
}, 60_000)
afterAll(async () => {
  await app?.close()
  await db?.close()
})

describe('Deskavo’s own WhatsApp number', () => {
  it('answers like the website agent and books a demo onto one WhatsApp lead', async () => {
    const sim = createWhatsAppSimulator({
      secret: SECRET,
      businessNumber: NUMBER,
      deliver: async (body, headers) => {
        const res = await app.inject({ method: 'POST', url: '/api/whatsapp/events', payload: body, headers })
        return { status: res.statusCode, json: res.json() }
      },
    })
    const phone = sim.phone(CUSTOMER, 'Sam')
    const say = async (text) => {
      await phone.says(text)
      await sim.settle()
      return sim.inbox(CUSTOMER).at(-1)
    }

    expect(await say('What does Deskavo do?')).toMatch(/Deskavo/i)
    expect(await say('I want a demo')).toMatch(/name/i)
    expect(await say('Sam Lee')).toMatch(/email|phone/i)
    expect(await say('sam@example.com')).toMatch(/day and time/i)
    // Impossible days and times are refused, and the question stays open.
    expect(await say('30 Feb at 3pm')).toMatch(/There is no 30 February: February has 28 days/)
    expect(await say('Tuesday 25 pm')).toMatch(/There is no 25 pm/)
    expect(await say('Tuesday 3pm')).toMatch(/I have noted Tuesday 3pm.*name of your business/is)
    expect(await say('Lee Cleaning')).toMatch(/yes or no/i)
    const done = await say('yes')
    expect(done).toMatch(/Your demo request \(Tuesday 3pm\) is with the team/)
    // Every detail sent back to the customer, one per line.
    expect(done).toContain('*Your demo request*')
    expect(done).toContain('• *Name:* Sam Lee')
    expect(done).toContain('• *Email:* sam@example.com')
    expect(done).toContain(`• *Mobile:* +${CUSTOMER}`)
    expect(done).toContain('• *Business:* Lee Cleaning')
    expect(done).toContain('• *Preferred day and time:* Tuesday 3pm')

    const { rows: leads } = await db.query(`select contact_name, contact_phone, request, next_action, channel from leads where business_id = $1 and channel = 'whatsapp'`, [PULSE])
    expect(leads).toHaveLength(1)
    expect(leads[0]).toMatchObject({ contact_name: 'Sam Lee', contact_phone: `+${CUSTOMER}`, next_action: 'Book the demo' })
    expect(leads[0].request).toMatch(/What does Deskavo do\?/)
    expect(leads[0].request).toMatch(/Demo request: email sam@example.com, business Lee Cleaning, prefers Tuesday 3pm/)
    // No second lead from the website agent's outbox.
    const { rows: outbox } = await db.query(`select count(*)::int as n from agent_outbox where business_id = $1`, [PULSE])
    expect(outbox[0].n).toBe(0)
  })

  it('greets back, remembers the name, and does not ask it again for a demo', async () => {
    const sim = createWhatsAppSimulator({
      secret: SECRET,
      businessNumber: NUMBER,
      deliver: async (body, headers) => {
        const res = await app.inject({ method: 'POST', url: '/api/whatsapp/events', payload: body, headers })
        return { status: res.statusCode, json: res.json() }
      },
    })
    const phone = sim.phone('15550109444', 'U')
    const say = async (text) => {
      await phone.says(text)
      await sim.settle()
      return sim.inbox('15550109444').at(-1)
    }
    const hello = await say('Hlo')
    expect(hello).toMatch(/^Hi!/)
    expect(hello).toMatch(/I’m Trisha, Deskavo’s AI assistant\. What kind of business do you run\?/)
    expect(await say('Assalam o alaikum')).not.toMatch(/Reply "demo"/) // not on every reply
    expect(await say('my name is Ubaid')).toMatch(/Nice to meet you, Ubaid!/)
    expect(await say('what is my name?')).toBe('You told me your name is Ubaid.')
    expect(await say('demo')).toMatch(/Thanks, Ubaid\. What email or phone number/)
  })

  it('reads a name only when the message gives it', () => {
    expect(nameIn('my name is ubaid')).toBe('Ubaid')
    expect(nameIn("Hi, I'm Sam Lee")).toBe('Sam Lee')
    expect(nameIn('I am interested in a demo')).toBeNull()
    expect(nameIn('I am looking for pricing')).toBeNull()
  })
})
