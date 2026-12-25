// As record-golden.js, for the phone agent: what it is told, what each action answers, and what calls
// left in the database: node scripts/record-golden-phone.js  ->  apps/server/tests/golden/phone.json
import { writeFile } from 'node:fs/promises'
import { createDb, migrate, seed, IDS } from '@pulse/db'
import { callbackNumber } from '@pulse/shared'
import { createLeadMailer } from '../apps/api/src/leadEmails.js'
import { createActionGraph, runAction } from '../apps/api/src/voice/actions.js'
import { createSummaryGraph } from '../apps/api/src/voice/summary.js'
import { DEFAULT_HOURS } from '../apps/api/src/hours.js'
import { greetingFor, knowledgeForCall, receptionistPrompt, receptionistSettings, VOICE_CHOICES } from '../apps/api/src/voice/receptionist.js'
import { signCallToken, twilioSignature, twiml } from '../apps/api/src/voice/twilio.js'
import { texml } from '../apps/api/src/voice/telnyx.js'

const TZ = 'America/Toronto'
const MONDAY = Date.parse('2026-12-21T20:00:00Z') // 3 pm in Toronto
const SATURDAY = Date.parse('2026-12-26T15:00:00Z')
const PULSE = IDS.businesses.pulse

// ---- what it is told ----
const passages = [
  { kind: 'page', locale: 'en', title: 'Trust', body: 'Trust\nEvery answer comes from approved information.' },
  { kind: 'faq', locale: 'en', title: 'Hours', body: 'Mon to Fri.' },
  { kind: 'faq', locale: 'en', title: 'Offer', body: 'Founding offer: C$50 off for life.' },
  { kind: 'faq', locale: 'fr', title: 'Heures', body: 'Lun à ven.' },
  { kind: 'plan', locale: 'en', title: 'AI Receptionist', body: 'AI Receptionist: answers calls.' },
  { kind: 'other', title: 'Misc', body: 'Something else.' },
]
const long = Array.from({ length: 40 }, (_, i) => ({ kind: 'faq', locale: 'en', title: `Fact ${i}`, body: 'x'.repeat(600) }))
const PROMPTS = [
  { name: 'Trisha', seesNumber: true, passages, hours: null, now: MONDAY, soFar: [] },
  { name: null, seesNumber: false, passages: [], hours: DEFAULT_HOURS, now: SATURDAY, soFar: [] },
  { name: 'Angle', seesNumber: true, passages: long, hours: { mon: { open: '08:30', close: '17:00' }, wed: { open: '08:30', close: '12:15' } }, now: Date.parse('2026-12-21T05:05:00Z'),
    soFar: Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? 'agent' : 'caller', text: `line ${i} ${'y'.repeat(300)}` })) },
]
const prompts = PROMPTS.map((p) => ({ ...p, prompt: receptionistPrompt({ ...p, knowledge: knowledgeForCall(p.passages), timeZone: TZ, now: new Date(p.now) }) }))
const settings = receptionistSettings({ prompt: 'p', greeting: 'g' })
const greetings = [null, 'no_answer', 'dropped'].flatMap((r) => [null, 'Trisha'].map((n) => [r, n, greetingFor(r, n)]))

// ---- the phone companies ----
const T = signCallToken('secret', { c: 'CA1', f: null, v: 'é' }, { now: MONDAY })
const xml = {
  twilio: twiml.stream('wss://x.test/s', T, 'https://x.test/d?a=1&b=2'),
  twilioLast: twiml.stream('wss://x.test/s', T, null),
  telnyx: texml.stream('wss://x.test/s', T, 'https://x.test/d?a=1&b=2'),
  dial: twiml.dial('+15550100100', 'https://x.test/r?token=a&b', '+15550100199', 'https://x.test/b?token=c'),
  dialNoCaller: twiml.dial('+15550100100', 'https://x.test/r', null, 'https://x.test/b'),
  briefing: twiml.briefing(`<pricing> & "two" clinics'`, 'https://x.test/accept?token=1'),
  briefingNoReason: twiml.briefing(null, 'https://x.test/accept'),
  bye: twiml.sayAndHangUp("It's <over>"), connect: twiml.connect(), hangUp: twiml.hangUp(),
}
const signature = twilioSignature('12345', 'https://example.com/a?b=1', { To: '+1', CallSid: 'CA', Empty: '' })
const numbers = ['555 010 0142', '(555) 010-0199', '12', 'five five five oh one zero oh one four two', '+1 555 010 0100', '', null, 5550100142, '1234567890123456'].map((n) => [n, callbackNumber(n)])

// ---- calls ----
const demo = (args = {}) => ['book_demo', { caller_agreed: true, name: 'Rosa Diaz', business_name: 'Diaz Tiles', use_calling_number: true, preferred_time: 'Tuesday 3 pm', ...args }]
const message = (args = {}) => ['take_message', { caller_agreed: true, name: 'Rosa Diaz', use_calling_number: true, reason: 'Asks about French', ...args }]
const said = [{ role: 'agent', text: 'Hello' }, { role: 'caller', text: 'Hi, I have a question' }]
const end = (summary, more = {}) => ({ transcript: said, reason: 'agent_hung_up', summary, ...more })
const silent = { transcript: [], reason: 'caller_hung_up' }

// A customer: their calls, one after another. A call: { do: actions, end, ...what differs }. { sql } runs in between.
const CUSTOMERS = [
  [{ do: [demo(), demo({ preferred_time: 'Wednesday 10 am' })], end: end('Rosa asked for a demo.') }],
  [{ do: [demo({ caller_agreed: false }), demo({ caller_agreed: 'yes' }), message({ caller_agreed: false }), demo({ name: '' }), demo({ name: 7 }), demo({ phone: '12' }), message({ reason: ' ' }), message({ use_calling_number: false })], end: end(null) }],
  [{ from: null, do: [demo(), demo({ email: 'half an address' }), message(), demo({ email: 'Rosa@Example.test ', needs: 'Missed calls' })], end: end('fail') }],
  [{ do: [demo({ use_calling_number: false }), demo({ use_calling_number: false, email: 'half an address' }), demo({ email: 'half an address' })], end: end('x') }],
  [{ do: [demo({ business_name: 'rosa diaz' }), demo({ business_name: 'rosa diaz' })], end: end('x') }],
  [{ do: [demo({ business_name: '' }), demo({ business_name: undefined })], end: end('x') }],
  [{ do: ['February 30 at 3 pm', 'Saturday 1 pm', 'Tuesday 7 pm', 'yesterday at 5 pm', 'Tuesday morning', 'tomorrow', '', '14 January at 10 am', 'next Friday at noon'].map((preferred_time) => demo({ preferred_time, caller_agreed: false })), end: silent }],
  [{ do: [['suggest_plan', { channels: ['phone', 'website'], monthly_call_minutes: 200 }], message({ name: 'Ana', use_calling_number: false, phone: '555 010 0142', reason: 'Wants pricing' }), demo({ name: 'Ana', use_calling_number: false, email: 'ana@example.test' })], end: end('Ana asked about pricing.') }],
  [{ do: [['suggest_plan', {}], ['suggest_plan', { channels: 'phone' }], ['suggest_plan', { channels: ['whatsapp', 'fax'], monthly_chats: '9999.5' }], ['suggest_plan', { channels: ['phone', 'phone', 'whatsapp'], monthly_call_minutes: 5000 }], ['suggest_plan', { channels: ['website'], monthly_chats: -3 }]], end: silent }],
  [{ do: [['check_hours', {}], ['transfer_to_human', { reason: 'pricing <b>, "two" é_clinics?' }], ['end_call', {}], ['delete_everything', {}]], end: end('x', { reason: 'transferred' }) },
    { same: true, do: [message()], end: end('Rosa left a message.') }],
  [{ now: SATURDAY, do: [['check_hours', {}], ['transfer_to_human', {}]], end: silent }, { now: SATURDAY + 3600_000, do: [], end: end(null) }],
  [{ test: true, from: null, do: [['transfer_to_human', {}], message({ use_calling_number: false, phone: '5550100142' })], end: end('A test.') }, { test: true, from: null, do: [], end: end(null) }, { test: true, from: null, do: [], end: { transcript: [], reason: 'agent_error:FAILED_TO_THINK' } }],
  [{ canTransfer: false, hours: { mon: { open: '10:00', close: '15:01' } }, do: [['check_hours', {}], ['transfer_to_human', {}], demo({ preferred_time: 'Tuesday 11 am' })], end: { transcript: [], reason: 'connection_lost' } }],
  // The same customer again.
  [{ do: [demo()], end: end('Rosa asked for a demo on Tuesday.') }, { sql: `update leads set status = 'in_progress' where contact_phone like '%' || $1` },
    { do: [demo({ name: 'Rosa', preferred_time: 'Wednesday 11 am' }), demo({ name: 'Rosa', preferred_time: 'Thursday 11 am' })], end: end('Rosa moved the demo.') },
    { do: [message()], end: end('Rosa asked if we speak French.') }, { do: [], end: end('Rosa asked about hours.') }, { do: [message(), message({ reason: 'Asks about Spanish' }), demo()], end: end('x') }],
  [{ do: [], end: silent }, { do: [message({ name: 'Rosa' })], end: end('x') }, { sql: `update leads set status = 'booked' where contact_phone like '%' || $1` }, { do: [demo()], end: end('x') }],
  [{ do: [demo({ use_calling_number: false, phone: '555 010 0177' })], end: end('x') }, { do: [message({ email: 'rosa2@example.test' })], end: end('x') }],
]

const db = await createDb({ url: '' })
await migrate(db)
await seed(db)
const leadMailer = createLeadMailer({ db, to: 'team@example.test', sender: { name: 'test', send: async () => {} } })
leadMailer.kick = () => {} // the rows are compared, not the emails

const DUMP = {
  leads: `select id, channel, contact_name, contact_email, contact_phone, request, status, next_action, version, idempotency_key::text as key from leads where id in (select id from mine) order by ref`,
  notes: `select lead_id, body from notes where lead_id in (select id from mine) order by created_at, body`,
  calls: `select call_sid, caller_phone, test, started_at, ended_at, duration_seconds, outcome, end_reason, summary, lead_id, voice from receptionist_calls where call_sid like $2 order by started_at, call_sid`,
  log: `select action, level, entity_type, details from activity_log where id > $1 order by id`,
  alerts: `select kind, lead_id, count(*)::int as n from notifications where lead_id in (select id from mine) group by kind, lead_id order by kind, n`,
  emails: `select kind, status from lead_emails where lead_id in (select id from mine) order by created_at`,
}
const MINE = `with mine as (select distinct entity_id as id from activity_log where id > $1 and entity_type = 'lead' and $2::text is not null)`

const customers = []
for (const [i, calls] of CUSTOMERS.entries()) {
  const ten = `55501900${String(i).padStart(2, '0')}`
  const { rows: [{ marker }] } = await db.query('select coalesce(max(id), 0)::int as marker from activity_log')
  const steps = []
  let sid
  for (const [n, c] of calls.entries()) {
    if (c.sql) {
      await db.query(c.sql, [ten])
      steps.push({ sql: c.sql, params: [ten] })
      continue
    }
    if (!c.same) sid = `CA-${i}-${n}`
    const now = c.now ?? MONDAY + n * 600_000
    const call = { callSid: sid, businessId: PULSE, from: c.from === undefined ? `+1${ten}` : c.from, test: c.test ?? false, timeZone: TZ, hours: c.hours ?? null, canTransfer: c.canTransfer ?? true, startedAt: now, voice: 'helena' }
    const live = { ...call, memory: {} }
    const graph = createActionGraph({ db, leadMailer, now: () => now })
    const actions = []
    for (const [name, args] of c.do) actions.push({ name, args, answer: await runAction(graph, { name, args, call: live }) })
    const asked = []
    const { summary, ...ending } = c.end
    const model = summary && { generate: async ({ system, input }) => {
      asked.push({ system, input })
      if (summary === 'fail') throw new Error('scripted')
      return { summary, nextStep: 'x' }
    } }
    await createSummaryGraph({ db, model: model || null, leadMailer }).invoke({ call: live, ...ending, endedAt: now + 95_400 })
    steps.push({ call, now, actions, ending: { ...ending, summary: summary ?? null }, asked, reasonForStaff: live.memory.transferReason ?? null })
  }
  const left = {}
  for (const [name, sql] of Object.entries(DUMP)) {
    const all = `${sql.includes('mine)') || sql.includes('$2') ? MINE : ''} ${sql}`
    left[name] = (await db.query(all, all.includes('$2') ? [marker, `CA-${i}-%`] : [marker])).rows
  }
  customers.push({ marker, like: `CA-${i}-%`, steps, left })
}

await writeFile(new URL('../apps/server/tests/golden/phone.json', import.meta.url), `${JSON.stringify({ prompts, settings, greetings, voices: VOICE_CHOICES, token: T, xml, signature, numbers, mine: MINE, dump: DUMP, customers }, null, 1)}\n`)
console.log(`${customers.length} customers, ${customers.reduce((n, c) => n + c.steps.filter((s) => s.call).length, 0)} calls`)
await db.close()
