import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { COMPLAINT_NEXT_ACTION } from '@pulse/shared'
import { createDb, migrate, seed, IDS } from '@pulse/db'
import { createWhatsAppSimulator } from '@pulse/whatsapp'
import { buildApp } from '../src/app.js'
import { ensureLocalSiteKnowledge } from '../src/agent/knowledge.js'
import { createSiteAgent } from '../src/agent/agent.js'
import { createAgentOutbox } from '../src/agent/outbox.js'
import { createFakeChatModel } from '../src/agent/models.js'
import { asksHours, closedThen, hoursAnswer } from '../src/hours.js'
import { INDUSTRIES, SELLING, industriesForCall, industryIn, tellsAboutBusiness, trainingPassage } from '../src/training.js'
import { receptionistPrompt } from '../src/voice/receptionist.js'
import { createActionGraph, runAction } from '../src/voice/actions.js'

// Deskavo's three agents (phone, website chat, WhatsApp) work from the same training, hours and leads.

const PULSE = IDS.businesses.pulse
const TZ = 'America/Toronto'
const MONDAY_3PM = Date.parse('2026-12-21T20:00:00Z')
const SATURDAY = Date.parse('2026-12-26T15:00:00Z')
const SECRET = 'three-agents-secret-0123456789'
const NUMBER = '15550100777'
let db
let app
let clock = MONDAY_3PM

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  await db.query('update businesses set hours = $2, time_zone = $3 where id = $1', [PULSE, '{}', TZ])
  app = buildApp({ db, inquiryBusinessId: PULSE, autoDeliver: false, whatsappSecret: SECRET, now: () => clock })
  await app.ready()
  await ensureLocalSiteKnowledge(app.agentKnowledge, PULSE)
  await db.query(`insert into channels (business_id, kind, state, monthly_limit, phone_number) values ($1, 'whatsapp', 'on', 300, $2)`, [PULSE, NUMBER])
}, 60_000)
afterAll(async () => {
  await app?.close()
  await db?.close()
})

/** A website chat: send(text) returns the reply. */
async function website({ chat = null, now = MONDAY_3PM } = {}) {
  const agent = createSiteAgent({ db, knowledge: app.agentKnowledge, models: { chat }, businessId: PULSE, now: () => now })
  const chatId = await agent.startChat()
  return async (text) => {
    const r = await agent.reply({ chatId, messageId: crypto.randomUUID(), text })
    expect(r.status).toBe('ok')
    return r.reply
  }
}
/** A WhatsApp customer: say(text) returns the last message they got. */
function whatsapp(number, name = 'Sam', now = MONDAY_3PM) {
  const sim = createWhatsAppSimulator({
    secret: SECRET,
    businessNumber: NUMBER,
    now: () => now,
    deliver: async (body, headers) => {
      const res = await app.inject({ method: 'POST', url: '/api/whatsapp/events', payload: body, headers })
      return { status: res.statusCode, json: res.json() }
    },
  })
  const phone = sim.phone(number, name)
  return async (text) => {
    clock = now
    await phone.says(text)
    await sim.settle()
    return sim.inbox(number).at(-1)
  }
}
let calls = 0
async function phoneCall(name, args, { from, now = MONDAY_3PM } = {}) {
  const graph = createActionGraph({ db, now: () => now })
  const call = { callSid: `CA-three-${++calls}`, businessId: PULSE, from, test: false, timeZone: TZ, hours: {}, canTransfer: true, memory: { businessChecked: true } }
  await runAction(graph, { name, args: { ...args, caller_agreed: false }, call })
  return runAction(graph, { name, args: { ...args, caller_agreed: true }, call })
}
const leadsOf = async (last10, email = '') =>
  (await db.query(`select * from leads where business_id = $1 and (contact_phone like '%' || $2 or contact_email = $3) order by created_at`, [PULSE, last10, email])).rows
const notesOf = async (id) => (await db.query('select body from notes where lead_id = $1 order by created_at', [id])).rows.map((r) => r.body)
const deliver = () => createAgentOutbox({ db, now: () => MONDAY_3PM }).deliverPending()

describe('one training', () => {
  it('the phone agent’s prompt carries the shared selling rules and every kind of business', () => {
    const prompt = receptionistPrompt({ name: 'Rebecca', seesNumber: true, knowledge: '', hours: {}, timeZone: TZ, now: new Date(MONDAY_3PM) })
    for (const line of Object.values(SELLING)) expect(prompt).toContain(line)
    expect(prompt).toContain(industriesForCall())
  })

  it('the chat’s AI gets the same rules, and the training on that business first', async () => {
    const chat = createFakeChatModel(() => ({ kind: 'answer', answer: 'Got it. Deskavo answers calls in busy hours. Are you looking for more reservations or private parties?', sources: ['training:restaurants'] }))
    const send = await website({ chat })
    const r = await send('I run a restaurant and we miss calls')
    expect(r).toMatchObject({ kind: 'answer', by: 'ai', sources: ['training:restaurants'], offer: null })
    for (const line of Object.values(SELLING)) expect(chat.calls[0].system).toContain(line)
    expect(chat.calls[0].input.business).toEqual({ kind: 'restaurants', reply: 1 })
    expect(chat.calls[0].input.passages[0].text).toContain(INDUSTRIES[1].today)
  })

  it.each(INDUSTRIES.map((i) => [i.name, i]))('%s: website and WhatsApp say what Deskavo does today, then ask the question that fits', async (_name, i) => {
    const said = `We run a ${{ construction: 'construction company', restaurants: 'restaurant', academies: 'football academy', clinics: 'dental clinic', 'real-estate': 'real estate office', retail: 'clothing store' }[i.key]}`
    const web = await (await website())(said)
    const wa = await whatsapp(`1555010${2000 + INDUSTRIES.indexOf(i)}`)(said)
    for (const text of [web.text, wa]) {
      expect(text).toContain(i.today)
      expect(text).toContain(i.ask)
      expect(text).not.toContain(i.ideas.split(',')[0]) // not built: never offered as a feature
    }
  })

  it('an answer to our question carries the talk on; a question is still answered from the site', async () => {
    const send = await website()
    await send('I own a bakery')
    const next = await send('mostly missed calls')
    expect(next).toMatchObject({ kind: 'answer', sources: ['training:any'] })
    expect(next.text).toMatch(/free demo/)
    expect(next.offer).toBeTruthy()
    expect((await send('How long does setup take?')).sources[0]).toBe('faq:10')
  })

  it('an AI answer that promises results, or sells something not built, is not used', async () => {
    const never = await website({ chat: createFakeChatModel(() => ({ kind: 'answer', answer: 'With Deskavo you will never miss a call.', sources: ['training:clinics'] })) })
    expect((await never('I have a dental clinic')).by).toBe('approved')
    const soon = await website({ chat: createFakeChatModel(() => ({ kind: 'answer', answer: 'Our Booking Assistant would fit your clinic.', sources: ['training:clinics'] })) })
    expect((await soon('I have a dental clinic')).by).toBe('approved') // that plan cannot be ordered yet
    const review = createFakeChatModel((req) => (req.input.reply ? { supported: false, safe: true } : { kind: 'answer', answer: 'Deskavo sends appointment reminders to your patients.', sources: ['training:clinics'] }))
    const built = await website({ chat: review })
    expect((await built('I have a dental clinic')).by).toBe('approved')
    expect(review.calls).toHaveLength(2)
  })

  it('asked for something not built, says so plainly instead of guessing', async () => {
    const send = await website()
    await send('I have a dental clinic')
    expect((await send('do you send appointment reminders to patients?')).text).toMatch(/^That is not a ready feature today, but our team can look at it/)
    expect((await send('Can the AI book appointments?')).text).not.toMatch(/not a ready feature/)
  })

  it('writes prices in Canadian dollars', async () => {
    const send = await website({ chat: createFakeChatModel(() => ({ kind: 'answer', answer: 'It is $79 per month.', sources: ['plan:ai_receptionist'] })) })
    expect((await send('How much is the AI Receptionist?')).text).toMatch(/^It is C\$79 per month\./)
  })

  it('knows a business from a question about the product', () => {
    for (const t of ['I run a restaurant', "We're a plumbing company", 'my clinic misses calls every day', 'dental clinic', 'How can you help my restaurant?', 'we keep losing leads', 'J’ai un restaurant']) expect([t, tellsAboutBusiness(t)]).toEqual([t, true])
    for (const t of ['Can the AI book appointments for my clinic?', 'How much does it cost for a restaurant?', 'Which industries do you work with?', 'I have a question about your business', 'Is there a setup fee?', 'I want a demo', 'Can you fix my roof?']) expect([t, tellsAboutBusiness(t)]).toEqual([t, false])
    expect(industryIn('we do roofing')?.key).toBe('construction')
    expect(trainingPassage('any').body).not.toMatch(/Not built/)
  })
})

describe('one set of hours', () => {
  it('all three say the same: open now, or when the team opens', async () => {
    const at = async (now, from) => [
      (await (await website({ now }))('Are you open now?')).text,
      await whatsapp(from, 'Sam', now)('What are your hours?'),
      JSON.stringify(await runAction(createActionGraph({ db, now: () => now }), { name: 'check_hours', args: {}, call: { callSid: `CA-h-${now}`, businessId: PULSE, from: null, test: false, timeZone: TZ, hours: {}, memory: {} } })),
    ]
    for (const text of await at(MONDAY_3PM, '15550103001')) expect(text).toMatch(/open.*6 pm/i)
    for (const text of await at(SATURDAY, '15550103002')) expect(text).toMatch(/closed.*Monday at 9 am/i)
  })

  it('uses the hours set in the dashboard', async () => {
    await db.query('update businesses set hours = $2 where id = $1', [PULSE, JSON.stringify({ sat: { open: '10:00', close: '14:00' } })])
    try {
      expect((await (await website({ now: SATURDAY }))('Are you open today?')).text).toMatch(/open now, until 2 pm\. Our hours are Saturday, 10 am to 2 pm/)
    } finally {
      await db.query('update businesses set hours = $2 where id = $1', [PULSE, '{}'])
    }
  })

  it('no agent takes a demo time when the team is closed', async () => {
    const send = await website()
    for (const t of ['I would like to book an appointment', 'Sam Lee', 'closed@example.com']) await send(t)
    for (const t of ['Saturday 3 pm', 'Tuesday 8 pm', 'Tuesday 20:00', 'this weekend']) expect((await send(t)).text).toMatch(/^The team is closed then\. It is open Monday to Friday, 9 am to 6 pm\. What other day/)
    expect((await send('What are your hours?'))).toMatchObject({ kind: 'contact_question', text: expect.stringMatching(/open now.*What day and time suit you\?$/) })
    expect((await send('Tuesday 3 pm')).text).toMatch(/I have noted Tuesday 3 pm/)

    const say = whatsapp('15550103003')
    for (const t of ['demo', 'Sam Lee', 'closed2@example.com']) await say(t)
    expect(await say('Sunday 11 am')).toMatch(/The team is closed then/)

    const call = await phoneCall('book_demo', { name: 'Sam Lee', business_name: 'Lee', phone: '555 010 3004', preferred_time: 'Saturday 3 pm' })
    expect(JSON.stringify(call)).toMatch(/The team is closed then/)
  })

  it('in French too, with French times', async () => {
    const send = await website()
    for (const t of ['Je voudrais prendre rendez-vous', 'Luc', 'luc@example.com']) await send(t)
    expect((await send('mardi 20 h')).text).toMatch(/^L’équipe est fermée à ce moment-là\. Elle est ouverte : lundi à vendredi, 9 h à 18 h\./)
    expect((await send('mardi 15 h')).text).toMatch(/j’ai noté/)
  })

  it('asking for a person says when the team opens', async () => {
    expect((await (await website({ now: SATURDAY }))('I want to talk to a real person')).text).toMatch(/^Of course\. The team is closed right now and opens Monday at 9 am\. A person/)
  })

  it('a question about answering calls after hours is about the product', () => {
    for (const t of ['Can it answer calls after hours?', 'Does it work outside business hours?', 'What happens during opening hours?']) expect([t, asksHours(t)]).toEqual([t, false])
    for (const t of ['What are your hours?', 'are you open on Saturday?', 'When do you open?', 'opening hours']) expect([t, asksHours(t)]).toEqual([t, true])
    expect(closedThen({ weekday: 'mon', minutes: null }, null)).toBeNull()
    expect(hoursAnswer(null, TZ, new Date(MONDAY_3PM)).fr).toMatch(/ouverte en ce moment\. Nos heures : lundi à vendredi, 9 h à 18 h/)
  })
})

describe('one customer, one lead', () => {
  const askDemo = async (send, reach, name = 'Sam Lee') => {
    for (const t of ['I want to book a demo', name, reach, 'Lee Plumbing', 'yes']) await send(t)
    await deliver()
  }

  it('a phone caller who then uses the website chat keeps one lead', async () => {
    await phoneCall('take_message', { name: 'Sam Lee', reason: 'Question about prices', use_calling_number: true }, { from: '+15550104001' })
    const [before] = await leadsOf('5550104001')
    expect(before.channel).toBe('phone')
    const send = await website()
    await send('I run a plumbing company and we miss calls')
    await askDemo(send, '(555) 010-4001')
    const leads = await leadsOf('5550104001')
    expect(leads).toHaveLength(1)
    expect(leads[0]).toMatchObject({ id: before.id, next_action: 'Book the demo', version: before.version + 1 })
    expect(leads[0].request).toMatch(/Requested a demo in the website chat/)
    expect(leads[0].request).toMatch(/Told us: "I run a plumbing company and we miss calls"/)
    expect((await notesOf(before.id)).join('\n')).toMatch(/wrote again in the website chat and the request was updated.*Question about prices/s)
    const { rows } = await db.query(`select details->>'channel' as channel from activity_log where entity_id = $1 and action = 'lead.called_again'`, [before.id])
    expect(rows).toEqual([{ channel: 'chat' }])
  })

  it('two website chats with the same email keep one lead; a closed one starts a new lead that points to it', async () => {
    await askDemo(await website(), 'twice@example.com')
    await askDemo(await website(), 'Twice@example.com')
    let leads = await leadsOf('none', 'twice@example.com')
    expect(leads).toHaveLength(1)
    await db.query(`update leads set status = 'closed' where id = $1`, [leads[0].id])
    await askDemo(await website(), 'twice@example.com')
    leads = await leadsOf('none', 'twice@example.com')
    expect(leads).toHaveLength(2)
    expect(await notesOf(leads[1].id)).toEqual([`This customer has an earlier lead: ${leads[0].ref}.`])
  })

  it('a complaint stays on the lead; the demo request goes to a note', async () => {
    await db.query(`insert into leads (business_id, channel, contact_name, contact_email, request, next_action, due_date) values ($1, 'web_form', 'Ana', 'ana.c@example.com', 'Complaint: no reply', $2, '2026-12-22')`, [PULSE, COMPLAINT_NEXT_ACTION])
    await askDemo(await website(), 'ana.c@example.com', 'Ana')
    const [lead, ...more] = await leadsOf('none', 'ana.c@example.com')
    expect(more).toHaveLength(0)
    expect(lead).toMatchObject({ request: 'Complaint: no reply', next_action: COMPLAINT_NEXT_ACTION })
    expect((await notesOf(lead.id))[0]).toMatch(/Requested a demo/)
  })

  it('a phone caller who then writes on WhatsApp keeps one lead, and the team is told', async () => {
    await phoneCall('take_message', { name: 'Ali Khan', reason: 'Wants a call back', use_calling_number: true }, { from: '+15550104005' })
    const [before] = await leadsOf('5550104005')
    const alerts = async () => (await db.query('select count(*)::int as n from notifications where lead_id = $1', [before.id])).rows[0].n
    const n = await alerts()
    const say = whatsapp('15550104005', 'Ali')
    await say('What does Deskavo do?')
    expect(await alerts()).toBeGreaterThan(n)
    for (const t of ['I want a demo', 'Ali Khan', 'ali@example.com', 'Tuesday 3 pm', 'Khan Motors', 'yes']) await say(t)
    const leads = await leadsOf('5550104005')
    expect(leads).toHaveLength(1)
    expect(leads[0]).toMatchObject({ id: before.id, channel: 'phone', contact_email: 'ali@example.com', next_action: 'Book the demo' })
    expect(leads[0].request).toMatch(/^Demo request: email ali@example\.com/)
    expect((await notesOf(before.id)).join('\n')).toMatch(/What does Deskavo do\?.*Wants a call back/s)
  })

  it('a WhatsApp customer whose email is already on an open website lead carries on there', async () => {
    await askDemo(await website(), 'mina@example.com', 'Mina')
    const [site] = await leadsOf('none', 'mina@example.com')
    const say = whatsapp('15550104006', 'Mina')
    for (const t of ['What does Deskavo do?', 'I want a demo', 'Mina', 'mina@example.com', 'Tuesday 3 pm', 'skip', 'yes']) await say(t)
    const leads = await leadsOf('5550104006', 'mina@example.com')
    expect(leads.filter((l) => l.status !== 'closed').map((l) => l.id)).toEqual([site.id])
    expect((await notesOf(site.id)).join('\n')).toMatch(/From WhatsApp lead PL-\d+:\nWhat does Deskavo do\?/)
    const { rows } = await db.query('select lead_id from wa_conversations where customer_phone = $1', ['15550104006'])
    expect(rows).toEqual([{ lead_id: site.id }])
  })

  it('a website chat with a WhatsApp customer’s number goes on their WhatsApp lead', async () => {
    await whatsapp('15550104007', 'Zoe')('How much is the AI receptionist?')
    await askDemo(await website(), '555-010-4007', 'Zoe')
    const leads = await leadsOf('5550104007')
    expect(leads).toHaveLength(1)
    expect(leads[0].channel).toBe('whatsapp')
  })
})
