// As record-golden.js, for WhatsApp: signed gateway events through the first server, and what they
// left in the database: node scripts/record-golden-whatsapp.js  ->  apps/server/tests/golden/whatsapp.json
import { writeFile } from 'node:fs/promises'
import { createDb, migrate, seed, IDS } from '@pulse/db'
import { SIGNATURE_HEADER, signEvent } from '@pulse/whatsapp'
import { buildApp } from '../apps/api/src/app.js'
import { ensureLocalSiteKnowledge } from '../apps/api/src/agent/knowledge.js'
import { createWaKnowledge, keywords } from '../apps/api/src/whatsapp/knowledge.js'
import { LocalEmbeddings } from '../apps/api/src/agent/models.js'
import { nameFrom } from '../apps/api/src/whatsapp/rulesAgent.js'
import { SYSTEM_PROMPT } from '../apps/api/src/whatsapp/agent.js'

const SECRET = 'whatsapp-golden-secret-0123456789'
const START = Date.parse('2026-12-17T15:00:00Z')
const MIN = 60_000
const B = IDS.businesses
const NUMBERS = { harbour: '15550100300', site: '15550100777' }
const SETUP = [
  ['insert into channels (business_id, kind, phone_number) values ($1, \'whatsapp\', $2)', [B.harbourA, NUMBERS.harbour]],
  ['insert into channels (business_id, kind, phone_number, monthly_limit) values ($1, \'whatsapp\', $2, 300)', [B.pulse, NUMBERS.site]],
  [`insert into faq_sets (business_id, version, approver_name) values ($1, 9, 'Harbour office manager')`, [B.harbourA]],
  [
    `insert into faqs (faq_set_id, position, question, answer)
     select s.id, v.* from faq_sets s, (values
       (1, 'What are your hours?', 'We are open Monday to Friday, 9 am to 5 pm.'),
       (2, 'How much is a deep clean?', 'A deep clean of a one-bedroom home is $180.'),
       (3, 'Do you clean ovens?', 'Yes, oven cleaning is part of every deep clean.')) v where s.business_id = $1 and s.version = 9`,
    [B.harbourA],
  ],
]
const says = (...t) => t.map((text) => ({ kind: 'text', text }))
const voice = (said, seconds = 5) => [{ kind: 'voice', seconds, mime: 'audio/ogg; codecs=opus', audio: Buffer.from(said).toString('base64'), text: 'You are booked!' }]
const ai = (fields) => ({ intent: 'question', language: 'en', answered: true, faqIds: [], reply: '…', needsPerson: false, lead: { name: null, request: null, preferredTime: null }, ...fields })

// A scenario: what one customer does. A step is their message, { staff }, { wait: minutes }, or { sql }.
const SCENARIOS = [
  { steps: ['Do you clean ovens? I need one done Friday.', "I'm dana lee", 'Also the fridge please', 'What are your hours?', 'thanks!', '👍'] },
  { name: 'Marie Tremblay', steps: ['Bonjour, combien pour un nettoyage complet ?', 'Merci', 'Est-ce que vous faites les vitres ?', 'Je voudrais réserver demain', 'vendredi'] },
  { name: 'Ana', steps: ['Price for windows?', { repeat: true }, 'one more thing'] },
  { name: 'Ben', steps: ['What are your hours?', '12', 'Are you on Main Street?'] },
  { name: 'Cara', steps: ['Can someone call me?', { staff: true }, { staff: true }, 'My number is this one', { wait: 61 }, 'Hello again', 'any news?'] },
  { name: 'Cleo', steps: ['Can I talk to a real person please', 'hello?', { wait: 61 }, 'What are your hours?', { wait: 200 }, 'Do you do carpets?'] },
  { name: 'Élise', steps: ['Je voudrais parler à quelqu’un de l’équipe'] },
  { steps: [{ parts: [{ kind: 'other' }] }, 'Can I book a deep clean next week?', 'Sam Ortiz', 'Tuesday morning', 'ok great'] },
  { steps: ['Can I book a deep clean next week?', 'call me at 555 0100', 'How much is a deep clean?', 'whenever'] },
  { name: 'Eve', steps: ['Hi', { wait: 25 * 60 }, 'I need a quote', { wait: 25 * 60 }, 'Any news about my quote?'] },
  { name: 'Mo', steps: [{ parts: says('Hi, quick question', 'do you clean carpets') }, { parts: voice('do you clean boats') }, { parts: voice('Bonjour, vous faites les tapis ?') }] },
  { steps: [{ parts: voice('MUMBLE') }, { parts: voice('BROKEN') }, { parts: voice('long', 300) }, { parts: [...says('see this'), { kind: 'other' }] }] },
  { name: 'Over', steps: [{ sql: 'update channels set monthly_limit = 1 where phone_number = $1' }, 'Do you do roofs?', 'hello?', 'please'] },
  { name: 'Cy', steps: [{ sql: `update channels set monthly_limit = null, state = 'fallback' where phone_number = $1` }, 'What are your hours?', 'ok'] },
  { name: 'Off', steps: [{ sql: `update channels set state = 'off' where phone_number = $1` }, 'Hi there', { sql: `update channels set state = 'on' where phone_number = $1` }] },
  // With scripted AI answers.
  { name: 'Ada', ai: [ai({ faqIds: ['F1'], reply: 'We’re open Monday to Friday, 9 am to 5 pm.' }), ai({ intent: 'price', faqIds: ['F2'], reply: 'A deep clean is $180.' }), ai({ intent: 'price', faqIds: ['F2'], reply: 'A two-bedroom is $260.' })], steps: ['When are you open?', 'How much for a deep clean?', 'And a two-bedroom?'] },
  { ai: [ai({ answered: false, needsPerson: true, reply: 'Sure, carpets for $50!' }), ai({ intent: 'details', answered: false, reply: 'Thanks Kim!', lead: { name: 'Kim Bo', request: null, preferredTime: 'Friday 3pm' } })], steps: ['Do you clean carpets?', 'its Kim Bo, is friday 3pm ok?'] },
  { name: 'Rui Costa', ai: [ai({ intent: 'booking', answered: false, reply: 'You’re booked for Friday at 3 pm!' }), ai({ intent: 'question', faqIds: ['F9'], reply: 'Free parking.' }), 'fail'], steps: ['Can I book a clean this Friday?', 'Friday after 2', 'Is there parking?', 'Are you insured?'] },
  { name: 'Alex', ai: [ai({ intent: 'booking', answered: false, reply: 'Sure!', lead: { name: null, request: 'deep clean', preferredTime: 'Friday 3pm' } }), ai({ intent: 'smalltalk', reply: 'Nice, 3 of us!' }), ai({ intent: 'smalltalk', reply: 'Happy to help!' })], steps: ['Can you come Friday at 3pm?', 'we are three people', 'nice'] },
  { name: 'Zed', ai: [ai({ intent: 'other', language: 'fr', faqIds: ['F3'], reply: 'Oui, le four est compris.' }), ai({ intent: 'unclear', answered: true, faqIds: [], reply: 'Yes.' })], steps: ['Vous nettoyez les fours ?', 'hmm'] },
  // Deskavo's own number: the website agent.
  { site: true, name: 'Sam', steps: ['What does Deskavo do?', 'I want a demo', 'Sam Lee', 'sam@example.com', '30 Feb at 3pm', 'Tuesday 3pm', 'Lee Cleaning', 'yes', 'Which industries do you work with?', { wait: 45 }, 'what is my name?', 'demo'] },
  { site: true, name: 'U', steps: ['Hlo', 'Assalam o alaikum', 'my name is Ubaid', 'book a demo!', { staff: true }, 'ubaid@example.com', { wait: 61 }, 'I want to talk to a real person', 'Luc', 'luc@example.com', 'skip', 'yes'] },
  { site: true, name: 'Vic', steps: ['How much is the AI receptionist?', { parts: [{ kind: 'other' }] }, 'How does it work?', 'Which plans can I start today?', 'What does the Website Lead Desk never do?', 'free demo.', 'Vic', 'vic@example.com', 'skip', 'skip', 'no', 'appointment'] },
  // Already has an open lead from the website, with a complaint or not.
  { site: true, name: 'Pat', lead: { channel: 'web_form', email: 'pat@example.com', next: 'Reply' }, steps: ['Do you work with lawyers?', 'book a demo', 'Pat Moe', 'pat@example.com', 'tomorrow 3 pm', 'skip', 'yes', 'thanks'] },
  { site: true, name: 'Kit', lead: { channel: 'phone', phone: true, next: 'Handle the complaint' }, steps: ['Hello', 'I want an appointment', 'Kit', 'kit@example.com', 'tomorrow 3 pm', 'skip', 'yes', 'bye'] },
]

const db = await createDb({ url: '' })
await migrate(db)
await seed(db)
for (const [sql, params] of SETUP) await db.query(sql, params)
let clock = START
let script = null
const asked = []
const chat = {
  name: 'scripted',
  async generate({ input }) {
    if (!script) throw new Error('no AI here')
    asked.push(input)
    const next = script.shift()
    if (!next || next === 'fail') throw new Error('scripted failure')
    return next
  },
}
const transcriber = {
  name: 'scripted',
  async transcribe({ data }) {
    const said = Buffer.from(data, 'base64').toString()
    if (said === 'BROKEN') throw new Error('down')
    return said === 'MUMBLE' ? { text: '', language: 'other' } : { text: said, language: /bonjour|vous/i.test(said) ? 'fr' : 'en' }
  },
}
const options = { db, inquiryBusinessId: B.pulse, autoDeliver: false, now: () => clock, whatsappSecret: SECRET, whatsappTranscriber: transcriber }
const apps = {
  rules: buildApp(options),
  ai: buildApp({ ...options, whatsappModels: { chat, embeddings: new LocalEmbeddings() } }),
}
await Promise.all(Object.values(apps).map((a) => a.ready()))
await ensureLocalSiteKnowledge(apps.rules.agentKnowledge, B.pulse)

const DUMP = {
  leads: `select id, business_id, channel, contact_name, contact_email, contact_phone, request, status, next_action, due_date::text, version from leads l where id in (select id from mine)`,
  notes: `select lead_id, body from notes where lead_id in (select id from mine) order by created_at, body`,
  conversations: `select customer_name, state, language, ai_replies, lead_id, started_at, last_message_at, paused_until from wa_conversations where customer_phone = $1 order by started_at`,
  messages: `select m.direction, m.sender, m.kind, m.body, m.source, m.created_at from wa_messages m join wa_conversations c on c.id = m.conversation_id where c.customer_phone = $1 order by m.id`,
  log: `select action, level, entity_type, details from activity_log where entity_id in (select id from mine) order by id`,
  alerts: `select kind, lead_id, count(*)::int as n from notifications where lead_id in (select id from mine) group by kind, lead_id order by kind, lead_id`,
}
const MINE = `with mine as (select id from leads where contact_phone = '+' || $1 or id in (select lead_id from wa_conversations where customer_phone = $1) or contact_email = $2)`

const scenarios = []
for (const [i, s] of SCENARIOS.entries()) {
  const number = s.site ? NUMBERS.site : NUMBERS.harbour
  const phone = `1555019${String(i).padStart(4, '0')}`
  const app = s.ai ? apps.ai : apps.rules
  script = s.ai ? [...s.ai] : null
  asked.length = 0
  clock += 30 * MIN
  const steps = []
  if (s.lead) {
    const sql = `insert into leads (business_id, channel, contact_name, contact_email, contact_phone, request, next_action, due_date) values ($1, $2, $3, $4, $5, 'An older request', $6, '2026-12-30')`
    const params = [B.pulse, s.lead.channel, s.name, s.lead.email ?? null, s.lead.phone ? `+1 (555) 019-${phone.slice(-4)}` : null, s.lead.next]
    await db.query(sql, params)
    steps.push({ sql, params })
  }
  let last
  for (const step of s.steps) {
    clock += MIN
    if (step.wait) {
      clock += step.wait * MIN
      continue
    }
    if (step.sql) {
      await db.query(step.sql, [number])
      steps.push({ sql: step.sql, params: [number] })
      continue
    }
    const at = new Date(clock).toISOString()
    const id = `wa:${i}:${steps.length}`
    const parts = step.parts ?? says(step)
    const event = step.repeat === true ? last : step.staff ? { id, type: 'staff_message', channelNumber: number, to: phone, at }
      : { id, type: 'message', channelNumber: number, from: phone, name: s.name ?? null, at, parts: parts.map((p, n) => ({ id: `p${n}`, ...p })) }
    last = event
    const body = JSON.stringify(event)
    const res = await app.inject({ method: 'POST', url: '/api/whatsapp/events', payload: body, headers: { 'content-type': 'application/json', [SIGNATURE_HEADER]: signEvent(SECRET, body, { now: clock }) } })
    if (res.statusCode !== 200) throw new Error(`${res.statusCode} ${res.body}`)
    steps.push({ now: clock, event, answer: res.json() })
  }
  const left = {}
  for (const [name, sql] of Object.entries(DUMP)) left[name] = (await db.query(`${MINE} ${sql}`, [phone, s.lead?.email ?? '-'])).rows
  scenarios.push({ phone, email: s.lead?.email ?? '-', ai: s.ai ?? null, steps, asked: structuredClone(asked), left })
}
const usage = (await db.query(`select b.name, count(*)::int as n from usage_events e join businesses b on b.id = e.business_id where e.kind = 'wa_conversation' group by b.name order by b.name`)).rows
const limits = (await db.query(`select action, details from activity_log where entity_type = 'channel' and action like 'usage.%' order by id`)).rows

const QUESTIONS = ['what are your hours?', 'Are you on Main Street?', 'how much would a deep clean cost', 'oven', 'Est-ce que vous êtes ouverts ?', 'clean!']
const knowledge = createWaKnowledge({ embeddings: new LocalEmbeddings() })
const search = []
for (const q of QUESTIONS) search.push({ q, words: keywords(q), found: (await knowledge.search(db, B.harbourA, q)).map((f) => ({ ref: f.ref, confident: f.confident })) })
const names = ["I'm dana lee", "je m'appelle Élodie", 'call me at 555 0100', 'I would like to know about your prices', 'Hi, anne-marie o’neil!', "c'est Luc.", '', 'it is me'].map((t) => ({ text: t, name: nameFrom(t) }))

await writeFile(new URL('../apps/server/tests/golden/whatsapp.json', import.meta.url), `${JSON.stringify({ setup: SETUP, mine: MINE, dump: DUMP, prompt: SYSTEM_PROMPT, scenarios, usage, limits, search, names }, null, 1)}\n`)
console.log(`${scenarios.length} customers, ${scenarios.reduce((n, s) => n + s.steps.length, 0)} steps`)
await Promise.all(Object.values(apps).map((a) => a.close()))
await db.close()
