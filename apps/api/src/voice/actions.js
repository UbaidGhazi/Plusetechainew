import { createHash } from 'node:crypto'
import { Annotation, END, START, StateGraph } from '@langchain/langgraph'
import { PLANS, callbackNumber, checkSpokenWhen, hoursInWords, nextBusinessDay, todayIn } from '@pulse/shared'
import { recommend } from '../agent/advisor.js'
import { enqueueNotifications, staffOf } from '../notifications.js'
import { DEFAULT_HOURS, openState } from './receptionist.js'

// The receptionist's action graph (docs/ai-receptionist-plan.md, step 4).
//
// The AI only asks for an action; this graph decides whether it happens:
//
//   validate ─► decide ─► advise ─► save ─► notify ─► result
//      │          │
//      └──────────┴─► a plain sentence for the agent to say (missing detail, bad date, team closed)
//
// One call never makes two leads of the same kind: the lead's idempotency key is
// voice:<callSid>:<kind>, and asking again (a new demo time) updates that lead. A changed time is
// checked again like the first one. Nothing about the caller goes to the logs.

const KIND = { book_demo: 'demo_request', take_message: 'callback' }
const NEXT_ACTION = { demo_request: 'Book the demo', callback: 'Call back' }
/** Nothing about a caller is saved until they have heard it back and agreed (the AI reports their yes). */
const askFirst = (details) => `Nothing is saved yet. Read this back in one sentence: ${details.filter(Boolean).join(', ')}. Ask if it is right and if you may pass it to the team. Wait for the caller's answer; only after a yes, call this again with caller_agreed true.`
/** The business name is the detail phone lines garble most, so its letters are read back. */
const spelled = (business) => (business ? `${business} (say its unusual word, then its letters one by one)` : null)
const minutesOf = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))
/** Why the team cannot do a demo then, or null. */
function closedThen({ weekday, minutes }, hours) {
  const h = hours && Object.keys(hours).length ? hours : DEFAULT_HOURS
  if (!weekday || (h[weekday] && (minutes === null || (minutes >= minutesOf(h[weekday].open) && minutes < minutesOf(h[weekday].close))))) return null
  return `The team is closed then. It is open ${hoursInWords(h)}.`
}
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
/** A stable UUID for a text key (name-based, like UUID v5): the lead's idempotency key column is a uuid. */
export function keyUuid(key) {
  const h = createHash('sha1').update(`deskavo-voice:${key}`).digest('hex')
  const variant = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16)
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`
}

const planName = (code) => PLANS.find((p) => p.code === code)?.name ?? code
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

const State = Annotation.Root({
  name: Annotation(),
  args: Annotation(),
  call: Annotation(), // { callSid, businessId, from, test, timeZone, hours, memory }
  data: Annotation(),
  result: Annotation(), // { content, after? }
  lead: Annotation(),
})

function validate({ name, args = {}, call }, now) {
  const say = (content) => ({ result: { content } })
  if (name === 'suggest_plan') {
    const channels = [...new Set((Array.isArray(args.channels) ? args.channels : []).filter((c) => ['phone', 'website', 'whatsapp'].includes(c)))]
    if (!channels.length) return say('Ask where their customers reach them: phone calls, a website, or WhatsApp.')
    const n = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v)) : null)
    return { data: { channels, calls: n(args.monthly_call_minutes), chats: n(args.monthly_chats) } }
  }
  if (name === 'book_demo' || name === 'take_message') {
    const person = text(args.name, 80)
    if (person.length < 2) return say("Ask for the caller's name.")
    // Asked once only: some businesses do carry their owner's name.
    if (person.toLowerCase() === text(args.business_name, 80).toLowerCase() && !call.memory.nameChecked) {
      call.memory.nameChecked = true
      return say(`Nothing is saved yet. "${person}" is the business name. Ask who you are speaking with.`)
    }
    const calling = callbackNumber(call.from)
    const own = calling && args.use_calling_number === true
    const phone = own ? calling : args.phone ? callbackNumber(args.phone) : null
    if (args.phone && !phone) return say('That phone number does not look complete. Ask for it again, with the area code.')
    const said = text(args.email, 200).toLowerCase()
    const email = EMAIL.test(said) ? said : ''
    // Spelling an address over the phone goes wrong easily: a number is enough, so it is not asked twice.
    if (said && !email && !phone) return say(`That email address did not come through right. Do not ask for it again: ${calling ? 'ask if the team can reach them on the number they are calling from' : 'ask for a phone number instead'}.`)
    const reach = own ? 'the number they are calling from' : phone
    if (name === 'take_message') {
      if (!phone) return say('Ask for the best number to call them back, with the area code.')
      const reason = text(args.reason, 300)
      if (!reason) return say('Ask what the call is about, in a few words.')
      if (args.caller_agreed !== true) return say(askFirst([person, reach, reason]))
      return { data: { kind: KIND[name], name: person, phone, reason } }
    }
    if (!phone && !email) return say(calling ? 'Ask if the number they are calling from is the best one to reach them on.' : 'Ask for a phone number so the team can confirm the demo.')
    const checked = checkSpokenWhen(text(args.preferred_time, 120), { now, timeZone: call.timeZone })
    if (!checked.ok) return say(`${checked.en} Ask the caller for another day and time.`)
    const closed = closedThen(checked, call.hours)
    if (closed) return say(`${closed} Ask the caller for another day and time.`)
    // The AI often knows the business name and leaves it out; reminded once, as some callers have none.
    if (!text(args.business_name, 120) && !call.memory.businessChecked) {
      call.memory.businessChecked = true
      return say('Nothing is saved yet: business_name is missing. If the caller told you their business name, call this again now with it. If not, ask for it.')
    }
    if (args.caller_agreed !== true) return say(askFirst([person, spelled(text(args.business_name, 120)), reach, email, checked.label]))
    return { data: { kind: KIND[name], name: person, phone, email: email || null, businessName: text(args.business_name, 120) || null, needs: text(args.needs, 300) || null, preferredTime: checked.label } }
  }
  return {}
}

function decide({ name, args = {}, call }, now) {
  if (name === 'check_hours' || name === 'transfer_to_human') {
    const state = openState(call.hours, call.timeZone, now)
    if (name === 'check_hours') {
      return { result: { content: state.open ? `The team is open now, until ${state.closesAt}.` : `The team is closed now${state.nextOpen ? `; it opens ${state.nextOpen}` : ''}.` } }
    }
    if (!state.open) return { result: { content: `The team is closed now${state.nextOpen ? ` and opens ${state.nextOpen}` : ''}. Offer to take a message so they call back.` } }
    if (call.test) return { result: { content: 'This is a browser test call, so it cannot be transferred. Tell the caller the team will call them back, and offer to take a message.' } }
    if (!call.canTransfer) return { result: { content: 'Transfers are not set up yet. Offer to take a message so the team calls back.' } }
    // What the staff member hears before the caller is connected (no names or numbers: it is spoken).
    call.memory.transferReason = text(args.reason, 80).replace(/[^\p{L}\p{N} ,.'?-]/gu, '') || null
    return { result: { content: 'Say: "Connecting you to the team now, one moment." Then stop talking.', after: 'transfer' } }
  }
  if (name === 'end_call') return { result: { content: 'Say a short goodbye.', after: 'hangup' } }
  return {}
}

function advise({ name, data, call }) {
  if (name !== 'suggest_plan') return {}
  const { reply, recommendation } = recommend({ channels: data.channels, calls: data.calls, chats: data.chats })
  call.memory.recommendation = recommendation // goes on the demo request if they book one
  const spoken = reply.text.replace(/Request a free demo[^.]*\./, '').trim()
  return { result: { content: `${spoken} Then offer to book a free demo.` } }
}

function requestText(data, call) {
  const lines = [data.kind === 'demo_request' ? 'Requested a demo on a phone call with the AI receptionist.' : 'Left a message with the AI receptionist on a phone call.']
  if (data.preferredTime) lines.push(`Preferred time: ${data.preferredTime} (not confirmed yet)`)
  if (data.businessName) lines.push(`Business: ${data.businessName}`)
  if (data.needs) lines.push(`Needs: ${data.needs}`)
  if (data.reason) lines.push(`Reason: ${data.reason}`)
  const r = call.memory.recommendation
  if (r?.planCodes?.length) lines.push(`Recommended: ${r.planCodes.map(planName).join(' + ')} (uses ${r.channels.join(', ')})`)
  if (call.test) lines.push('Browser test call.')
  return lines.join('\n').slice(0, 1000)
}

async function save({ data, call }, { db, leadMailer }) {
  const key = keyUuid(`${call.callSid}:${data.kind}`)
  const request = requestText(data, call)
  return db.transaction(async (tx) => {
    const { rows: [existing] } = await tx.query('select id from leads where idempotency_key = $1', [key])
    if (existing) {
      await tx.query(
        `update leads set contact_name = $2, contact_phone = coalesce($3, contact_phone), contact_email = coalesce($4, contact_email), request = $5 where id = $1`,
        [existing.id, data.name, data.phone ?? null, data.email ?? null, request],
      )
      return { lead: { id: existing.id, created: false } }
    }
    const { rows: [b] } = await tx.query('select tenant_id, time_zone from businesses where id = $1', [call.businessId])
    const { rows: [lead] } = await tx.query(
      `insert into leads (business_id, channel, contact_name, contact_email, contact_phone, request, status, next_action, due_date, idempotency_key)
       values ($1, 'phone', $2, $3, $4, $5, 'new', $6, $7, $8) returning id`,
      [call.businessId, data.name, data.email ?? null, data.phone ?? null, request, NEXT_ACTION[data.kind], nextBusinessDay(todayIn(b.time_zone)), key],
    )
    await tx.query(
      `insert into activity_log (tenant_id, business_id, action, entity_type, entity_id, details) values ($1, $2, 'lead.created', 'lead', $3, $4)`,
      [b.tenant_id, call.businessId, lead.id, JSON.stringify({ channel: 'phone', source: 'voice_agent', kind: data.kind, test: Boolean(call.test) })],
    )
    await enqueueNotifications(tx, { userIds: await staffOf(tx, call.businessId), kind: 'lead.new', leadId: lead.id, businessId: call.businessId })
    // Emailed to LEAD_ALERT_EMAIL once the call ends, so the email has the call summary too.
    if (!call.test) await leadMailer?.enqueue(tx, { leadId: lead.id, businessId: call.businessId, kind: data.kind === 'demo_request' ? 'phone_demo' : 'phone_message' })
    return { lead: { id: lead.id, created: true } }
  })
}

function notify({ data, lead }, { notifier }) {
  if (lead?.created) notifier?.kick()
  const said = data.kind === 'demo_request'
    ? `Saved. Tell the caller their demo request for ${data.preferredTime} is with the team, who will confirm the time with them. Do not say it is booked.`
    : 'Saved. Tell the caller the team will call them back.'
  return { result: { content: lead?.created ? said : `Updated. ${said}` } }
}

/** The compiled graph: invoke with { name, args, call } and read .result. */
export function createActionGraph({ db, notifier = null, leadMailer = null, now = () => Date.now() }) {
  const clock = () => new Date(now())
  const stopped = (s) => (s.result ? END : 'next')
  return new StateGraph(State)
    .addNode('validate', (s) => validate(s, clock()))
    .addNode('decide', (s) => decide(s, clock()))
    .addNode('advise', (s) => advise(s))
    .addNode('save', (s) => save(s, { db, leadMailer }))
    .addNode('notify', (s) => notify(s, { notifier }))
    .addEdge(START, 'validate')
    .addConditionalEdges('validate', stopped, { [END]: END, next: 'decide' })
    .addConditionalEdges('decide', stopped, { [END]: END, next: 'advise' })
    .addConditionalEdges('advise', (s) => (s.result ? END : s.data?.kind ? 'save' : END), { [END]: END, save: 'save' })
    .addEdge('save', 'notify')
    .addEdge('notify', END)
    .compile()
}

/** Runs one function call through the graph; unknown names get a plain refusal. */
export async function runAction(graph, { name, args, call }) {
  if (!['check_hours', 'suggest_plan', 'book_demo', 'take_message', 'transfer_to_human', 'end_call'].includes(name)) {
    return { content: 'That action is not available. Offer to take a message instead.' }
  }
  const out = await graph.invoke({ name, args, call })
  return out.result ?? { content: 'Done.' }
}
