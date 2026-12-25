import { EventEmitter } from 'node:events'
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import { WebSocket } from 'ws'
import { createDb, migrate, seed, IDS, DEV_AUTH } from '@pulse/db'
import { buildApp } from '../src/app.js'
import { totp } from '../src/auth/totp.js'
import { DEFAULT_HOURS, openState } from '../src/hours.js'
import { knowledgeForCall, plansForCall, receptionistPrompt, receptionistSettings, RECEPTIONIST_FUNCTIONS } from '../src/voice/receptionist.js'
import { createActionGraph, keyUuid, runAction } from '../src/voice/actions.js'
import { createSummaryGraph } from '../src/voice/summary.js'
import { createLeadMailer } from '../src/leadEmails.js'
import { signCallToken, twilioSignature, twiml, verifyCallToken } from '../src/voice/twilio.js'
import { createReceptionist } from '../src/voice/call.js'

// Deskavo's AI receptionist (docs/ai-receptionist-plan.md): the brain, the action graph, the
// after-call summary, the Twilio routes and one call through the stream, with a stand-in for
// Deepgram's socket (no network, no keys). Numbers are fictional 555-01xx ones.

const PULSE = IDS.businesses.pulse
const SECRET = 'voice-agent-secret-0123456789abcdef'
const TWILIO_TOKEN = 'twilio-auth-token-for-tests'
const PUBLIC = 'https://voice.example.test'
const TZ = 'America/Toronto'
// Monday 21 December 2026, 3 pm in Toronto.
const MONDAY_3PM = Date.parse('2026-12-21T20:00:00Z')
let db

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
}, 60_000)
afterAll(() => db?.close())
// These tests share a few made-up numbers: a closed lead is not continued, so each test starts clean.
beforeEach(() => db.query(`update leads set status = 'closed' where business_id = $1 and channel = 'phone'`, [PULSE]))

let calls = 0
const callOf = (over = {}) => ({ callSid: `CA-test-${++calls}`, businessId: PULSE, from: '+15550100123', test: false, timeZone: TZ, hours: DEFAULT_HOURS, canTransfer: true, memory: { businessChecked: true }, ...over })
const leadsOf = async (callSid) => (await db.query('select * from leads where idempotency_key = any($1::uuid[])', [['demo_request', 'callback', 'no_details', 'missed'].map((k) => keyUuid(`${callSid}:${k}`))])).rows

describe('what the receptionist knows', () => {
  it('knows when the team is open, and when it next opens', () => {
    expect(openState(null, TZ, new Date(MONDAY_3PM))).toEqual({ open: true, closesAt: '6 pm' })
    expect(openState(null, TZ, new Date(Date.parse('2026-12-21T13:00:00Z')))).toEqual({ open: false, nextOpen: 'today at 9 am' }) // 8 am
    expect(openState(null, TZ, new Date(Date.parse('2026-12-26T15:00:00Z')))).toEqual({ open: false, nextOpen: 'Monday at 9 am' }) // Saturday
    expect(openState(null, TZ, new Date(Date.parse('2026-12-21T23:30:00Z')))).toEqual({ open: false, nextOpen: 'tomorrow at 9 am' }) // 6:30 pm
  })

  it('says live plans with prices, coming-soon ones by name only', () => {
    const text = plansForCall()
    expect(text).toMatch(/AI Receptionist: C?\$?[\d,.]+.* a month/)
    expect(text).toMatch(/Coming soon, not available to order yet: .*Reply Studio/)
    expect(text).not.toMatch(/Reply Studio: /)
  })

  it('keeps refused content (the founding offer) out of the prompt', () => {
    const text = knowledgeForCall([
      { kind: 'faq', locale: 'en', title: 'Hours', body: 'Mon to Fri.' },
      { kind: 'faq', locale: 'en', title: 'Offer', body: 'Founding offer: C$50 off for life.' },
      { kind: 'faq', locale: 'fr', title: 'Heures', body: 'Lun à ven.' },
    ])
    expect(text).toContain('Hours')
    expect(text).not.toMatch(/C\$50|Heures/)
  })

  it('never outgrows what Deepgram reads: website text makes room for the rules and the call so far', () => {
    const knowledge = Array.from({ length: 40 }, (_, i) => `## Fact ${i}\n${'x'.repeat(600)}`).join('\n\n')
    const soFar = Array.from({ length: 40 }, (_, i) => ({ role: 'caller', text: `line ${i} ${'y'.repeat(300)}` }))
    const prompt = receptionistPrompt({ knowledge, hours: null, timeZone: TZ, soFar })
    expect(prompt.length).toBeLessThan(25_000)
    expect(prompt).toContain('line 39')
    expect(prompt).toContain('Construction and trades')
    expect(prompt).toContain('## Fact 0\n')
    expect(prompt).not.toContain('## Fact 39')
    expect(prompt.endsWith('x'.repeat(600))).toBe(true) // whole passages
  })

  it("speaks Twilio's audio both ways and lists every action", () => {
    const s = receptionistSettings({ prompt: 'p', greeting: 'g' })
    expect(s.audio).toEqual({ input: { encoding: 'mulaw', sample_rate: 8000 }, output: { encoding: 'mulaw', sample_rate: 8000, container: 'none' } })
    // The backup model has the same instructions and actions as the first.
    expect(s.agent.think.map((m) => m.provider.model)).toEqual(['gemini-3.5-flash-lite', 'claude-haiku-4-5'])
    for (const think of s.agent.think) {
      expect(think.endpoint).toBeUndefined() // Deepgram runs the models: no key of ours is sent
      expect(think.functions.map((f) => f.name)).toEqual(RECEPTIONIST_FUNCTIONS.map((f) => f.name))
    }
  })
})

const notesOf = async (leadId) => (await db.query('select body from notes where lead_id = $1 order by created_at', [leadId])).rows.map((r) => r.body)

describe('the action graph', () => {
  const graph = () => createActionGraph({ db, now: () => MONDAY_3PM })

  it('saves one demo request per call, and a new time updates it', async () => {
    const call = callOf()
    const first = await runAction(graph(), { name: 'book_demo', args: { caller_agreed: true, name: 'Sam Lee', business_name: 'Lee Plumbing', phone: '(555) 010-0199', preferred_time: 'Tuesday 3 pm' }, call })
    expect(first.content).toMatch(/^Saved\. .*will confirm the time/)
    let [lead] = await leadsOf(call.callSid)
    expect(lead).toMatchObject({ business_id: PULSE, channel: 'phone', contact_name: 'Sam Lee', contact_phone: '5550100199', status: 'new', next_action: 'Book the demo' })
    expect(lead.request).toMatch(/Preferred time: .*not confirmed/)
    expect(lead.request).toContain('Business: Lee Plumbing')

    const again = await runAction(graph(), { name: 'book_demo', args: { caller_agreed: true, name: 'Sam Lee', phone: '5550100199', preferred_time: 'Wednesday 10 am' }, call })
    expect(again.content).toMatch(/^Updated\./)
    const rows = await leadsOf(call.callSid)
    expect(rows).toHaveLength(1)
    expect(rows[0].request).toMatch(/Wednesday/)
    const { rows: log } = await db.query(`select * from activity_log where entity_id = $1 and action = 'lead.created'`, [rows[0].id])
    expect(log).toHaveLength(1)
  })

  it('asks again for a date that does not exist, or missing details, and saves nothing', async () => {
    const call = callOf()
    expect((await runAction(graph(), { name: 'book_demo', args: { name: 'Sam', phone: '5550100199', preferred_time: 'February 30 at 3 pm' }, call })).content).toMatch(/Ask the caller for another day and time/)
    expect((await runAction(graph(), { name: 'book_demo', args: { name: 'Sam', preferred_time: 'Tuesday' }, call })).content).toMatch(/number they are calling from/)
    expect((await runAction(graph(), { name: 'take_message', args: { name: 'Sam', phone: '12', reason: 'x' }, call })).content).toMatch(/does not look complete/)
    expect(await leadsOf(call.callSid)).toHaveLength(0)
  })

  it("asks for the caller's own name when it was given the business name, but only once", async () => {
    const call = callOf({ callSid: 'CA-own-name' })
    const args = { caller_agreed: true, name: 'Gus Gardens', business_name: 'gus gardens', phone: '5550100172', preferred_time: 'Friday 11 am' }
    expect((await runAction(graph(), { name: 'book_demo', args, call })).content).toMatch(/Nothing is saved yet.*who you are speaking with/)
    expect((await runAction(graph(), { name: 'book_demo', args, call })).content).toMatch(/^Saved/) // the owner's name is the business name
  })

  it('takes the number the caller is calling from, and does not get stuck on an email address', async () => {
    const call = callOf({ callSid: 'CA-reach' })
    const demo = { name: 'Sande', business_name: 'Norvan Construction', preferred_time: 'Thursday at 1 pm' }
    const run = async (args, c = call) => (await runAction(graph(), { name: 'book_demo', args: { ...demo, ...args }, call: c })).content
    expect(await run({ email: 'norvan constructions gmail' })).toMatch(/Do not ask for it again: ask if the team can reach them on the number they are calling from/)
    expect(await run({ email: 'norvan constructions gmail' }, callOf({ from: null }))).toMatch(/ask for a phone number instead/)
    expect(await run({ use_calling_number: true })).toMatch(/Norvan Construction .*letters.*the number they are calling from, Thursday \d+ \w+ \d{4}, 1 pm/)
    expect(await run({ use_calling_number: true, email: 'half an address', caller_agreed: true })).toMatch(/^Saved.*Thursday \d+ \w+ \d{4}, 1 pm/)
    const [lead] = await leadsOf('CA-reach')
    expect(lead).toMatchObject({ contact_name: 'Sande', contact_phone: '15550100123', contact_email: null })
  })

  it('reminds the AI once when it leaves out the business name', async () => {
    const call = callOf({ callSid: 'CA-business', memory: {} })
    const args = { caller_agreed: true, name: 'Sam', phone: '5550100199', preferred_time: 'Tuesday 3 pm' }
    expect((await runAction(graph(), { name: 'book_demo', args, call })).content).toMatch(/^Nothing is saved yet: business_name is missing/)
    expect((await runAction(graph(), { name: 'book_demo', args, call })).content).toMatch(/^Saved/)
  })

  it('does not take a demo when the team is closed', async () => {
    const at = async (preferred_time) => (await runAction(graph(), { name: 'book_demo', args: { name: 'Sam', phone: '5550100199', preferred_time }, call: callOf() })).content
    expect(await at('Saturday 1 pm')).toMatch(/closed then.*another day and time/)
    expect(await at('Tuesday 7 pm')).toMatch(/closed then/)
    expect(await at('yesterday at 5 pm')).toMatch(/already passed/)
    expect(await at('Tuesday morning')).toMatch(/Tuesday \d+ \w+ \d{4}, morning/)
  })

  it('saves nothing until the caller has heard the details and agreed', async () => {
    const call = callOf({ callSid: 'CA-consent' })
    const count = async () => (await db.query('select count(*)::int as n from leads')).rows[0].n
    const before = await count()
    const demo = { name: 'Gus', phone: '5550100172', preferred_time: 'Friday 11 am' }
    for (const args of [demo, { ...demo, caller_agreed: false }, { ...demo, caller_agreed: 'yes' }]) {
      expect((await runAction(graph(), { name: 'book_demo', args, call })).content).toMatch(/^Nothing is saved yet\. .*Gus.*Friday/)
    }
    expect((await runAction(graph(), { name: 'take_message', args: { name: 'Gus', phone: '5550100172', reason: 'Pricing' }, call })).content).toMatch(/^Nothing is saved yet/)
    expect(await count()).toBe(before)
    expect((await runAction(graph(), { name: 'book_demo', args: { ...demo, caller_agreed: true }, call })).content).toMatch(/^Saved/)
    expect(await count()).toBe(before + 1)
  })

  it('takes a message and puts the recommended plan on the demo request', async () => {
    const call = callOf()
    const advice = await runAction(graph(), { name: 'suggest_plan', args: { channels: ['phone', 'website'], monthly_call_minutes: 200 }, call })
    expect(advice.content).toMatch(/offer to book a free demo/)
    await runAction(graph(), { name: 'take_message', args: { caller_agreed: true, name: 'Ana', phone: '555 010 0142', reason: 'Wants pricing for two locations' }, call })
    await runAction(graph(), { name: 'book_demo', args: { caller_agreed: true, name: 'Ana', email: 'ana@example.test', preferred_time: 'Thursday 11 am' }, call })
    // One caller, one lead: the demo takes over the message, which moves to a note.
    const rows = await leadsOf(call.callSid)
    expect(rows.map((r) => r.next_action)).toEqual(['Book the demo'])
    expect(rows[0].request).toMatch(/Recommended: /)
    expect((await notesOf(rows[0].id))[0]).toMatch(/Wants pricing for two locations/)
  })

  it('transfers only when the team is open and it is a real call', async () => {
    const open = await runAction(graph(), { name: 'transfer_to_human', args: {}, call: callOf() })
    expect(open.after).toBe('transfer')
    const closed = await runAction(createActionGraph({ db, now: () => Date.parse('2026-12-26T15:00:00Z') }), { name: 'transfer_to_human', args: {}, call: callOf() })
    expect(closed).toEqual({ content: expect.stringMatching(/closed now and opens Monday at 9 am\. Offer to take a message/) })
    expect((await runAction(graph(), { name: 'transfer_to_human', args: {}, call: callOf({ test: true }) })).after).toBeUndefined()
    expect((await runAction(graph(), { name: 'end_call', args: {}, call: callOf() })).after).toBe('hangup')
    expect((await runAction(graph(), { name: 'delete_everything', args: {}, call: callOf() })).content).toMatch(/not available/)
  })
})

describe('after the call', () => {
  const summaries = (model = null) => createSummaryGraph({ db, model })

  it('adds the summary to the lead the call made', async () => {
    const call = callOf()
    await runAction(createActionGraph({ db, now: () => MONDAY_3PM }), { name: 'take_message', args: { caller_agreed: true, name: 'Ana', phone: '5550100142', reason: 'Pricing' }, call })
    const model = { generate: async () => ({ summary: 'Ana asked about pricing and wants a call back.', nextStep: 'Call back' }) }
    await summaries(model).invoke({ call, transcript: [{ role: 'caller', text: 'Hi, pricing please' }] })
    const [lead] = await leadsOf(call.callSid)
    expect(lead.request).toMatch(/Call summary: Ana asked about pricing/)
  })

  it('a caller who left no details still becomes a "Call back" lead; a test call does not', async () => {
    const spoke = callOf()
    await summaries().invoke({ call: spoke, transcript: [{ role: 'caller', text: 'What do you do?' }, { role: 'agent', text: 'Deskavo answers…' }] })
    const [lead] = await leadsOf(spoke.callSid)
    expect(lead).toMatchObject({ contact_name: 'Caller', contact_phone: '+15550100123', next_action: 'Call back' })
    expect(lead.request).toMatch(/Call summary: Not available/)
    expect(lead.request).not.toContain('What do you do') // callers are told no transcript is kept

    const silent = callOf({ from: '+15550100124' })
    await summaries().invoke({ call: silent, transcript: [] })
    expect((await leadsOf(silent.callSid))[0].request).toMatch(/^Missed call/)

    const test = callOf({ test: true })
    await summaries().invoke({ call: test, transcript: [{ role: 'caller', text: 'Testing' }] })
    expect(await leadsOf(test.callSid)).toHaveLength(0)
  })

  const callRow = async (callSid) => (await db.query('select * from receptionist_calls where call_sid = $1', [callSid])).rows[0]
  const emailsOf = async (leadId) => (await db.query('select kind from lead_emails where lead_id = $1', [leadId])).rows.map((r) => r.kind)
  const mailer = () => {
    const queued = []
    return { queued, kick: () => {}, enqueue: async (tx, job) => { queued.push(job); await tx.query(`insert into lead_emails (lead_id, business_id, kind) values ($1, $2, $3)`, [job.leadId, job.businessId, job.kind]) } }
  }

  it('records every call: length, outcome and summary, without the transcript', async () => {
    const call = callOf({ startedAt: MONDAY_3PM })
    const leadMailer = mailer()
    await runAction(createActionGraph({ db, leadMailer, now: () => MONDAY_3PM }), { name: 'book_demo', args: { caller_agreed: true, name: 'Sam', phone: '5550100199', preferred_time: 'Tuesday 3 pm' }, call })
    const model = { generate: async () => ({ summary: 'Sam booked a demo for Tuesday.', nextStep: 'Confirm' }) }
    await createSummaryGraph({ db, model, leadMailer }).invoke({ call, transcript: [{ role: 'caller', text: 'secret words' }], reason: 'agent_hung_up', endedAt: MONDAY_3PM + 154_000 })
    const row = await callRow(call.callSid)
    expect(row).toMatchObject({ outcome: 'demo_request', duration_seconds: 154, end_reason: 'agent_hung_up', summary: 'Sam booked a demo for Tuesday.', caller_phone: '+15550100123', test: false })
    expect(JSON.stringify(row)).not.toContain('secret words')
    const [lead] = await leadsOf(call.callSid)
    expect(row.lead_id).toBe(lead.id)
    expect(await emailsOf(lead.id)).toEqual(['phone_demo'])
  })

  it('emails "call back" leads, but nothing for browser test calls', async () => {
    const leadMailer = mailer()
    const call = callOf()
    await createSummaryGraph({ db, leadMailer }).invoke({ call, transcript: [{ role: 'caller', text: 'Hello?' }], reason: 'caller_hung_up' })
    const [lead] = await leadsOf(call.callSid)
    expect(await emailsOf(lead.id)).toEqual(['phone_callback'])
    expect((await callRow(call.callSid)).outcome).toBe('no_details')

    const test = callOf({ test: true })
    await runAction(createActionGraph({ db, leadMailer, now: () => MONDAY_3PM }), { name: 'take_message', args: { caller_agreed: true, name: 'Ana', phone: '5550100142', reason: 'x' }, call: test })
    expect(leadMailer.queued.filter((j) => j.kind === 'phone_message')).toHaveLength(0)
  })

  it('a test call the agent ended with a goodbye is a test call; one where the agent broke is dropped', async () => {
    const bye = callOf({ test: true })
    await createSummaryGraph({ db }).invoke({ call: bye, transcript: [{ role: 'caller', text: 'Parlez-vous français ?' }], reason: 'agent_hung_up' })
    expect((await callRow(bye.callSid)).outcome).toBe('test')
    const broke = callOf({ test: true })
    await createSummaryGraph({ db }).invoke({ call: broke, transcript: [], reason: 'agent_error:FAILED_TO_THINK' })
    expect((await callRow(broke.callSid)).outcome).toBe('failed')
  })

  it('a transferred call is not a missed call, and coming back after no answer updates the same row', async () => {
    const call = callOf({ startedAt: MONDAY_3PM })
    await createSummaryGraph({ db }).invoke({ call, transcript: [{ role: 'caller', text: 'A person please' }], reason: 'transferred', endedAt: MONDAY_3PM + 60_000 })
    expect(await leadsOf(call.callSid)).toHaveLength(0)
    expect((await callRow(call.callSid)).outcome).toBe('transferred')
    // Nobody answered: the caller is back with the agent and leaves a message.
    const back = { ...call, startedAt: MONDAY_3PM + 90_000, memory: {} }
    await runAction(createActionGraph({ db, now: () => MONDAY_3PM }), { name: 'take_message', args: { caller_agreed: true, name: 'Lee', phone: '5550100177', reason: 'Pricing' }, call: back })
    await createSummaryGraph({ db }).invoke({ call: back, transcript: [{ role: 'caller', text: 'Ok' }], reason: 'agent_hung_up', endedAt: MONDAY_3PM + 180_000 })
    const { rows } = await db.query('select * from receptionist_calls where call_sid = $1', [call.callSid])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ outcome: 'callback', duration_seconds: 180 })
  })
})

describe('the same customer on another call', () => {
  // Each test is another customer, with their own number.
  let last = 49
  let ten
  beforeEach(() => { ten = `55501001${++last}`.slice(0, 10) })
  const model = (summary) => ({ generate: async () => ({ summary, nextStep: 'x' }) })
  const open = async () => (await db.query(`select * from leads where business_id = $1 and status not in ('booked', 'closed') and right(regexp_replace(contact_phone, '\\D', '', 'g'), 10) = $2`, [PULSE, ten])).rows
  const demo = (call, args = {}, deps = {}) => runAction(createActionGraph({ db, now: () => MONDAY_3PM, ...deps }), { name: 'book_demo', args: { caller_agreed: true, name: 'Rosa Diaz', business_name: 'Diaz Tiles', use_calling_number: true, preferred_time: 'Tuesday 3 pm', ...args }, call })
  const message = (call, args = {}) => runAction(createActionGraph({ db, now: () => MONDAY_3PM }), { name: 'take_message', args: { caller_agreed: true, name: 'Rosa Diaz', use_calling_number: true, reason: 'Asks about French', ...args }, call })
  const end = (call, summary, deps = {}) => createSummaryGraph({ db, model: model(summary), ...deps }).invoke({ call, transcript: [{ role: 'caller', text: 'Hi' }], reason: 'agent_hung_up' })
  const callOn = (over) => callOf({ from: `+1${ten}`, ...over })

  it('updates the open lead, keeps its owner, status and name, and moves the earlier request to a note', async () => {
    const first = callOn()
    await demo(first)
    await end(first, 'Rosa asked for a demo on Tuesday.')
    const [before] = await open()
    await db.query(`update leads set status = 'in_progress' where id = $1`, [before.id])

    const second = callOn()
    const said = await demo(second, { name: 'Rosa', preferred_time: 'Wednesday 11 am', phone: ten })
    expect(said.content).toMatch(/^Saved\./) // the same words as for a new caller: we never say we know them
    await end(second, 'Rosa moved the demo to Wednesday.')

    const rows = await open()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: before.id, ref: before.ref, status: 'in_progress', contact_name: 'Rosa Diaz' })
    expect(rows[0].version).toBeGreaterThan(before.version)
    expect(rows[0].request).toMatch(/Wednesday[^]*Rosa moved the demo/)
    expect(rows[0].request).not.toMatch(/Tuesday/)
    const notes = await notesOf(before.id)
    expect(notes).toHaveLength(1)
    expect(notes[0]).toMatch(/called again[^]*Tuesday[^]*Rosa asked for a demo on Tuesday/)
    expect(notes[0]).toMatch(/Name given this time: Rosa$/)
    // Both calls are in the call list, on the one lead.
    const { rows: calls } = await db.query('select lead_id from receptionist_calls where call_sid = any($1)', [[first.callSid, second.callSid]])
    expect(calls.map((c) => c.lead_id)).toEqual([before.id, before.id])
  })

  it('a changed time later in the second call updates the lead without another note', async () => {
    await demo(callOn())
    const second = callOn()
    await demo(second, { preferred_time: 'Wednesday 11 am' })
    expect((await demo(second, { preferred_time: 'Thursday 11 am' })).content).toMatch(/^Updated/)
    const rows = await open()
    expect(rows).toHaveLength(1)
    expect(rows[0].request).toMatch(/Thursday/)
    expect(await notesOf(rows[0].id)).toHaveLength(1)
  })

  it('a message, or a call without details, is a note on the demo request, which stands', async () => {
    await demo(callOn())
    const second = callOn()
    await message(second)
    await end(second, 'Rosa asked if we speak French.')
    await end(callOn(), 'Rosa asked about hours.')
    const rows = await open()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ next_action: 'Book the demo' })
    expect(rows[0].request).not.toMatch(/French|hours/)
    const notes = (await notesOf(rows[0].id)).join('\n')
    expect(notes).toMatch(/Asks about French[^]*Rosa asked if we speak French[^]*Rosa asked about hours/)
  })

  it('a missed call turns into the real request when they call back', async () => {
    await createSummaryGraph({ db }).invoke({ call: callOn(), transcript: [], reason: 'caller_hung_up' })
    expect((await open())[0]).toMatchObject({ contact_name: 'Caller', next_action: 'Call back' })
    await demo(callOn())
    const rows = await open()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ contact_name: 'Rosa Diaz', next_action: 'Book the demo' })
    expect((await notesOf(rows[0].id))[0]).toMatch(/Missed call/)
  })

  it('knows a customer who gave another number, by the number they call from', async () => {
    const first = callOn()
    await demo(first, { use_calling_number: false, phone: '555 010 0177' })
    await end(first, 'x')
    await message(callOn())
    const { rows } = await db.query(`select contact_phone from leads where business_id = $1 and channel = 'phone' and status <> 'closed'`, [PULSE])
    expect(rows).toEqual([{ contact_phone: '5550100177' }])
  })

  it('goes on the lead the website already made', async () => {
    const { rows: [web] } = await db.query(
      `insert into leads (business_id, channel, contact_name, contact_email, request, next_action, due_date) values ($1, 'chat', 'Rosa Diaz', 'Rosa@Example.test', 'Asked on the website', 'Call back', '2026-12-30') returning id`, [PULSE])
    await demo(callOn(), { use_calling_number: false, email: 'rosa@example.test' })
    const { rows: [lead] } = await db.query('select * from leads where id = $1', [web.id])
    expect(lead).toMatchObject({ channel: 'chat', next_action: 'Book the demo' })
    expect((await notesOf(web.id))[0]).toMatch(/Asked on the website/)
    await db.query(`update leads set status = 'closed' where id = $1`, [web.id])
  })

  it('starts a new lead after a booked or closed one, and points to it', async () => {
    await demo(callOn())
    const [old] = await open()
    await db.query(`update leads set status = 'booked' where id = $1`, [old.id])
    await demo(callOn())
    const rows = await open()
    expect(rows).toHaveLength(1)
    expect(rows[0].id).not.toBe(old.id)
    expect(await notesOf(rows[0].id)).toEqual([`This customer has an earlier lead: ${old.ref}.`])
  })

  it('two calls at the same moment make one lead', async () => {
    await Promise.all([demo(callOn()), demo(callOn(), { preferred_time: 'Wednesday 11 am' })])
    expect(await open()).toHaveLength(1)
  })

  it('keeps other customers, other businesses and test calls apart', async () => {
    await demo(callOn())
    await demo(callOf({ from: '+15550100189' }))
    await demo(callOn({ test: true, from: null }), { use_calling_number: false, phone: ten })
    await demo(callOn({ businessId: IDS.businesses.maple ?? Object.values(IDS.businesses).find((b) => b !== PULSE) }))
    const rows = await open()
    expect(rows).toHaveLength(2) // the real one and the browser test's
    for (const row of rows) expect(await notesOf(row.id)).toEqual([])
  })

  it('emails the team again when a customer comes back', async () => {
    const sent = []
    const leadMailer = createLeadMailer({ db, to: 'team@example.test', sender: { name: 'test', send: async (mail) => sent.push(mail.subject) } })
    await demo(callOn(), {}, { leadMailer })
    await leadMailer.deliverPending()
    const before = sent.length
    await demo(callOn(), { preferred_time: 'Wednesday 11 am' }, { leadMailer })
    await leadMailer.deliverPending()
    expect(sent.length).toBe(before + 1)
    expect(sent.at(-1)).toMatch(/Rosa Diaz/)
  })
})

describe('Twilio signatures and call tokens', () => {
  it('checks tokens: signed, for one call, short-lived', () => {
    const t = signCallToken(SECRET, { c: 'CA1' }, { now: 1000 })
    expect(verifyCallToken(SECRET, t, { now: 2000 })).toMatchObject({ c: 'CA1' })
    expect(verifyCallToken(SECRET, t, { now: 1000 + 3 * 60_000 })).toBeNull()
    expect(verifyCallToken('another-secret', t, { now: 2000 })).toBeNull()
    expect(verifyCallToken(SECRET, `${t}x`, { now: 2000 })).toBeNull()
  })

  it('a transfer rings the team for 20 seconds and briefs whoever answers', () => {
    const out = twiml.dial('+15550100100', 'https://x.test/result?token=a&b', null, 'https://x.test/briefing?token=c')
    expect(out).toContain('<Dial timeout="20" action="https://x.test/result?token=a&amp;b" method="POST">')
    expect(out).toContain('<Number url="https://x.test/briefing?token=c" method="POST">+15550100100</Number>')
    expect(twiml.briefing('<b>', 'https://x.test/accept')).toContain('The caller wants: &lt;b&gt;.')
  })

  it("matches Twilio's documented example", () => {
    // Twilio's worked example ("Explore the algorithm yourself", docs/usage/security; auth token 12345).
    const params = { Digits: '1234', To: '+18005551212', From: '+14158675310', Caller: '+14158675310', CallSid: 'CA1234567890ABCDE' }
    expect(twilioSignature('12345', 'https://example.com/myapp.php?foo=1&bar=2', params)).toBe('L/OH5YylLD5NRKLltdqwSvS0BnU=')
  })
})

// ---- routes and a whole call through the stream, with a stand-in for Deepgram ----

class FakeAgent extends EventEmitter {
  readyState = 1
  sent = []
  send(data) {
    this.sent.push(Buffer.isBuffer(data) ? data : JSON.parse(data))
    this.emit('sent')
  }
  close() {
    this.readyState = 3
  }
  json(msg) {
    this.emit('message', Buffer.from(JSON.stringify(msg)), false)
  }
}

describe('routes', () => {
  let app
  let sampleFetches = 0
  const agents = []

  beforeAll(async () => {
    app = buildApp({
      db,
      autoDeliver: false,
      inquiryBusinessId: PULSE,
      now: () => MONDAY_3PM,
      authRateLimit: { max: 1000, timeWindow: '1 minute' },
      voiceAgent: {
        deepgramKey: 'unused', geminiKey: 'unused', secret: SECRET, publicUrl: PUBLIC,
        twilio: { accountSid: 'AC-test', authToken: TWILIO_TOKEN, phone: null },
        staffNumber: '+15550100100',
        blockedNumbers: ['+15550100666'],
        fetch: async () => {
          sampleFetches++
          return new Response(new Uint8Array([0x49, 0x44, 0x33]), { status: 200 })
        },
        openAgent: () => {
          const a = new FakeAgent()
          agents.push(a)
          return a
        },
      },
    })
    await app.listen({ port: 0, host: '127.0.0.1' })
  })
  afterAll(() => app?.close())

  const form = (o) => new URLSearchParams(o).toString()
  const fromTwilio = (url, params, sign = true) =>
    app.inject({
      method: 'POST', url, payload: form(params),
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...(sign ? { 'x-twilio-signature': twilioSignature(TWILIO_TOKEN, `${PUBLIC}${url}`, params) } : {}) },
    })

  it('answers a signed call with a stream to the agent, and refuses an unsigned one', async () => {
    // Its own number: the calls saved above, at the real time, must not count towards this one's hourly limit.
    const params = { CallSid: 'CA-route-1', From: '+15550100124', To: '+15550100999' }
    expect((await fromTwilio('/api/voice/twilio/incoming', params, false)).statusCode).toBe(403)
    const forged = await app.inject({ method: 'POST', url: '/api/voice/twilio/incoming', payload: form(params), headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': twilioSignature('wrong', `${PUBLIC}/api/voice/twilio/incoming`, params) } })
    expect(forged.statusCode).toBe(403)
    const res = await fromTwilio('/api/voice/twilio/incoming', params)
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toMatch(/text\/xml/)
    expect(res.body).toContain('<Stream url="wss://voice.example.test/api/voice/stream">')
    const token = res.body.match(/name="token" value="([^"]+)"/)[1]
    expect(verifyCallToken(SECRET, token, { now: MONDAY_3PM })).toMatchObject({ c: 'CA-route-1', f: '+15550100124' })
  })

  it('an unanswered transfer goes back to the agent, which offers a callback', async () => {
    const token = signCallToken(SECRET, { c: 'CA-route-2', f: '+15550100123' }, { now: MONDAY_3PM })
    const url = `/api/voice/twilio/transfer-result?token=${encodeURIComponent(token)}`
    const missed = await fromTwilio(url, { CallSid: 'CA-route-2', DialCallStatus: 'no-answer' })
    const back = missed.body.match(/name="token" value="([^"]+)"/)[1]
    expect(verifyCallToken(SECRET, back, { now: MONDAY_3PM })).toMatchObject({ c: 'CA-route-2', r: 'no_answer' })
    expect((await fromTwilio(url, { CallSid: 'CA-route-2', DialCallStatus: 'completed' })).body).toContain('<Stream') // voicemail
    await fromTwilio(`/api/voice/twilio/accept?token=${encodeURIComponent(token)}`, { CallSid: 'CA-child', Digits: '1' })
    expect((await fromTwilio(url, { CallSid: 'CA-route-2', DialCallStatus: 'completed' })).body).toContain('<Hangup/>')
    expect((await fromTwilio(url, { CallSid: 'CA-other', DialCallStatus: 'no-answer' })).statusCode).toBe(403)
  })

  it('ends calls from blocked numbers, and from a number that called too often this hour', async () => {
    const blocked = await fromTwilio('/api/voice/twilio/incoming', { CallSid: 'CA-route-3', From: '+1 (555) 010-0666' })
    expect(blocked.body).toContain('cannot take more calls')
    expect(blocked.body).not.toContain('<Stream')
    for (let i = 0; i < 5; i++) {
      await db.query(
        `insert into receptionist_calls (business_id, call_sid, caller_phone, started_at, ended_at, duration_seconds, outcome, end_reason) values ($1, $2, '+15550100555', $3, $3, 30, 'no_details', 'caller_hung_up')`,
        [PULSE, `CA-spam-${i}`, new Date(MONDAY_3PM - 10 * 60_000)],
      )
    }
    expect((await fromTwilio('/api/voice/twilio/incoming', { CallSid: 'CA-route-4', From: '+15550100555' })).body).toContain('cannot take more calls')
    expect((await fromTwilio('/api/voice/twilio/incoming', { CallSid: 'CA-route-5', From: '+15550100556' })).body).toContain('<Stream')
  })

  it('the staff member hears why the caller wants a person before the transfer connects', async () => {
    const token = signCallToken(SECRET, { c: 'CA-route-6', w: 'pricing for two clinics' }, { now: MONDAY_3PM })
    const url = `/api/voice/twilio/briefing?token=${encodeURIComponent(token)}`
    expect((await fromTwilio(url, { CallSid: 'CA-child' }, false)).statusCode).toBe(403)
    const res = await fromTwilio(url, { CallSid: 'CA-child' })
    expect(res.body).toContain('<Say>Deskavo A I call. The caller wants: pricing for two clinics. Press 1 to take the call.</Say>')
  })

  async function as(email) {
    let res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: DEV_AUTH.password } })
    if (res.json().mfaRequired) {
      const challenge = res.cookies.find((c) => c.name === 'pulse_mfa').value
      res = await app.inject({ method: 'POST', url: '/api/auth/mfa', payload: { code: totp(DEV_AUTH.totpSecret) }, headers: { cookie: `pulse_mfa=${challenge}` } })
    }
    const cookie = `pulse_session=${res.cookies.find((c) => c.name === 'pulse_session').value}`
    const csrf = (await app.inject({ method: 'GET', url: '/api/auth/csrf', headers: { cookie } })).json().token
    return { cookie, 'x-csrf-token': csrf }
  }

  it('only admins get a browser test call, and it runs a whole call through the stream', async () => {
    expect((await app.inject({ method: 'POST', url: '/api/admin/voice/test-call', headers: await as('sales@pulse.test') })).statusCode).toBe(403)
    const res = await app.inject({ method: 'POST', url: '/api/admin/voice/test-call', headers: await as('admin@pulse.test') })
    expect(res.statusCode).toBe(200)
    const { token, path } = res.json()

    const { port } = app.server.address()
    const phone = new WebSocket(`ws://127.0.0.1:${port}${path}`)
    const heard = []
    phone.on('message', (m) => heard.push(JSON.parse(m.toString())))
    await new Promise((r) => phone.once('open', r))
    phone.send(JSON.stringify({ event: 'start', start: { streamSid: 'MZ-test', callSid: null, customParameters: { token } } }))

    while (!agents.length) await new Promise((r) => setTimeout(r, 10))
    const agent = agents.at(-1)
    agent.json({ type: 'Welcome' })
    const settings = agent.sent[0]
    expect(settings.type).toBe('Settings')
    expect(settings.agent.greeting).toMatch(/Deskavo/)
    expect(settings.agent.think[0].prompt).toMatch(/TEAM HOURS/)

    agent.json({ type: 'SettingsApplied' })
    agent.emit('message', Buffer.from([1, 2, 3]), true)
    agent.json({ type: 'FunctionCallRequest', functions: [{ id: 'f1', name: 'check_hours', arguments: '{}', client_side: true }] })
    while (agent.sent.length < 2) await new Promise((r) => agent.once('sent', r))
    expect(agent.sent[1]).toMatchObject({ type: 'FunctionCallResponse', id: 'f1', content: expect.stringMatching(/team is (open|closed)/) })
    while (!heard.length) await new Promise((r) => setTimeout(r, 10))
    expect(heard[0]).toEqual({ event: 'media', streamSid: 'MZ-test', media: { payload: Buffer.from([1, 2, 3]).toString('base64') } })
    phone.close()
  })

  it('admins see the latest calls with masked numbers and an estimated cost', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/admin/voice/calls', headers: await as('sales@pulse.test') })).statusCode).toBe(403)
    const res = await app.inject({ method: 'GET', url: '/api/admin/voice/calls', headers: await as('admin@pulse.test') })
    expect(res.statusCode).toBe(200)
    const body = res.json()
    const spam = body.calls.find((c) => c.callSid === 'CA-spam-0')
    expect(spam).toMatchObject({ callerPhone: '•••• 0555', durationSeconds: 30, outcome: 'no_details' })
    expect(spam.estimatedCostUsd).toBeCloseTo(0.0835)
    expect(JSON.stringify(body)).not.toContain('5550100555')
    expect(body.rates).toEqual({ deepgram: 0.075, twilio: 0.0085 })
    // The month total adds Twilio only for phone calls: test calls cost Deepgram minutes alone.
    const { rows: [m] } = await db.query(
      `select coalesce(sum(ceil(duration_seconds / 60.0)) filter (where test), 0)::int as t, coalesce(sum(ceil(duration_seconds / 60.0)) filter (where not test), 0)::int as p
         from receptionist_calls where business_id = $1 and started_at >= date_trunc('month', now())`,
      [PULSE],
    )
    expect(body.month.estimatedCostUsd).toBeCloseTo((m.t + m.p) * 0.075 + m.p * 0.0085, 2) // the API rounds to a tenth of a cent
  })

  it('the Agents page lists the three agents with this month’s use, for admins only', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/admin/agents', headers: await as('sales@pulse.test') })).statusCode).toBe(403)
    const res = await app.inject({ method: 'GET', url: '/api/admin/agents', headers: await as('admin@pulse.test') })
    expect(res.statusCode).toBe(200)
    const { agents } = res.json()
    expect(agents.map((a) => a.key)).toEqual(['website', 'whatsapp', 'voice'])
    const voice = agents.find((a) => a.key === 'voice')
    const { rows: [m] } = await db.query(
      `select count(*)::int as calls, coalesce(sum(ceil(duration_seconds / 60.0)), 0)::int as minutes from receptionist_calls where started_at >= date_trunc('month', $1::timestamptz)`,
      [new Date(MONDAY_3PM)],
    )
    expect(voice).toMatchObject({ name: 'AI Receptionist', detail: '/admin/voice', callsThisMonth: m.calls, minutesThisMonth: m.minutes })
    expect(voice.activeLast7Days).toBeGreaterThan(0) // the Pulse business took calls this week
    for (const a of agents) expect(a).toEqual(expect.objectContaining({ businesses: expect.any(Number), leadsThisMonth: expect.any(Number), activeLast7Days: expect.any(Number) }))
  })

  it('a client account shows its go-live steps, worked out from its data', async () => {
    const { rows: [t] } = await db.query(`select id, plan_code, status from tenants where not internal order by name limit 1`)
    expect((await app.inject({ method: 'GET', url: `/api/admin/tenants/${t.id}/go-live`, headers: await as('sales@pulse.test') })).statusCode).toBe(403)
    const admin = await as('admin@pulse.test')
    expect((await app.inject({ method: 'GET', url: '/api/admin/tenants/not-a-uuid/go-live', headers: admin })).statusCode).toBe(404)
    const res = await app.inject({ method: 'GET', url: `/api/admin/tenants/${t.id}/go-live`, headers: admin })
    expect(res.statusCode).toBe(200)
    const { steps, done, total } = res.json()
    expect(steps[0]).toMatchObject({ key: 'account', done: true })
    expect(steps.at(-1)).toMatchObject({ key: 'active', done: t.status === 'active' })
    expect(done).toBe(steps.filter((s) => s.done).length)
    expect(total).toBe(steps.length)
  })

  it('admins pick one voice or let the voices take turns, call by call', async () => {
    const admin = await as('admin@pulse.test')
    const put = (body) => app.inject({ method: 'PUT', url: '/api/admin/voice/settings', headers: admin, payload: body })
    expect((await app.inject({ method: 'GET', url: '/api/admin/voice/settings', headers: await as('sales@pulse.test') })).statusCode).toBe(403)
    const first = (await app.inject({ method: 'GET', url: '/api/admin/voice/settings', headers: admin })).json()
    expect(first).toMatchObject({ mode: 'turns', voice: 'helena', rotation: ['helena', 'andromeda', 'thalia', 'athena'] })
    expect(first.choices.map((c) => c.key)).toEqual(['helena', 'andromeda', 'thalia', 'athena'])

    expect((await put({ mode: 'turns', voice: 'helena', rotation: ['athena'] })).statusCode).toBe(422)
    expect((await put({ mode: 'one', voice: 'robot' })).statusCode).toBe(422)
    const saved = await put({ mode: 'turns', voice: 'helena', rotation: ['athena', 'helena', 'nope', 'athena'] })
    expect(saved.json()).toEqual({ mode: 'turns', voice: 'helena', rotation: ['helena', 'athena'] })
    const { rows: log } = await db.query(`select details from activity_log where action = 'receptionist.voice_changed' order by id desc limit 1`)
    expect(log[0].details).toMatchObject({ mode: 'turns', rotation: ['helena', 'athena'] })

    const NAMES = { helena: 'Trisha', andromeda: 'Sasha', athena: 'Rebecca' } // the website's names for the voices
    // Each new call takes the next voice; a caller back from an unanswered transfer keeps theirs.
    const r = createReceptionist({ db, knowledge: { published: async () => null }, businessId: PULSE, config: { secret: SECRET, geminiKey: 'g' }, now: () => MONDAY_3PM })
    const start = async (extra = {}) => {
      const token = signCallToken(SECRET, { c: `CA-voice-${Math.random()}`, t: 1, ...extra }, { now: MONDAY_3PM })
      const s = await r.hooks.start({ callSid: null, parameters: { token } })
      expect(s.settings.agent.greeting).toContain(`I'm ${NAMES[s.context.voice]}, the AI receptionist`)
      expect(s.settings.agent.think[0].prompt).toContain(`You are ${NAMES[s.context.voice]}, the AI receptionist`)
      return [s.context.voice, s.settings.agent.speak.provider.model]
    }
    expect(await start()).toEqual(['helena', 'aura-2-helena-en'])
    expect(await start()).toEqual(['athena', 'aura-2-athena-en'])
    expect(await start()).toEqual(['helena', 'aura-2-helena-en'])
    expect(await start({ v: 'athena' })).toEqual(['athena', 'aura-2-athena-en'])
    expect(await start()).toEqual(['athena', 'aura-2-athena-en']) // the carried voice did not use up a turn

    await put({ mode: 'one', voice: 'andromeda', rotation: [] })
    expect(await start()).toEqual(['andromeda', 'aura-2-andromeda-en'])
  })

  it('with no setting saved, the four voices take turns in order, call after call', async () => {
    const business = IDS.businesses.harbourA // no receptionist setting yet
    const r = createReceptionist({ db, knowledge: { published: async () => null }, businessId: business, config: { secret: SECRET, geminiKey: 'g' }, now: () => MONDAY_3PM })
    const voices = []
    for (let i = 0; i < 5; i++) {
      const token = signCallToken(SECRET, { c: `CA-row-${i}`, t: 1 }, { now: MONDAY_3PM })
      voices.push((await r.hooks.start({ callSid: null, parameters: { token } })).context.voice)
    }
    expect(voices).toEqual(['helena', 'andromeda', 'thalia', 'athena', 'helena'])
  })

  it('plays a sample of each voice, made once', async () => {
    const admin = await as('admin@pulse.test')
    const get = (v) => app.inject({ method: 'GET', url: `/api/admin/voice/samples/${v}`, headers: admin })
    expect((await get('robot')).statusCode).toBe(404)
    const a = await get('thalia')
    expect(a.statusCode).toBe(200)
    expect(a.headers['content-type']).toBe('audio/mpeg')
    await get('thalia')
    expect(sampleFetches).toBe(1)
  })

  it('refuses a stream without a valid token', async () => {
    const { port } = app.server.address()
    const before = agents.length
    const phone = new WebSocket(`ws://127.0.0.1:${port}/api/voice/stream`)
    await new Promise((r) => phone.once('open', r))
    phone.send(JSON.stringify({ event: 'start', start: { streamSid: 'MZ-x', callSid: 'CA-x', customParameters: { token: 'forged' } } }))
    await new Promise((r) => phone.once('close', r))
    expect(agents.length).toBe(before)
  })
})
