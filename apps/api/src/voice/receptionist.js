import { PLANS, formatCad, hoursInWords } from '@pulse/shared'
import { NEVER_IN_KNOWLEDGE } from '../agent/knowledge.js'

// Deskavo's AI receptionist: what it knows and how it talks (docs/ai-receptionist-plan.md, step 3).
//
// The prompt is built from Deskavo's published (admin-approved) website knowledge and from PLANS,
// so a price changed on the pricing page changes what the phone agent says. Nothing is typed here
// that the approved knowledge does not hold, apart from how to behave on a call.

/** Deskavo's team hours when the business has none set: Monday to Friday, 9 am to 6 pm. */
export const DEFAULT_HOURS = Object.freeze(
  Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri'].map((d) => [d, { open: '09:00', close: '18:00' }])),
)
export const DEFAULT_VOICE = 'aura-2-helena-en' // caring, natural: chosen over Thalia for a front desk
/** The four voices an admin can pick from (Deepgram Aura-2, English), in the order shown. */
export const VOICE_CHOICES = Object.freeze([
  { key: 'helena', name: 'Helena', model: 'aura-2-helena-en', description: 'Caring, natural, friendly' },
  { key: 'andromeda', name: 'Andromeda', model: 'aura-2-andromeda-en', description: 'Casual, expressive, relaxed' },
  { key: 'thalia', name: 'Thalia', model: 'aura-2-thalia-en', description: 'Clear, confident, upbeat' },
  { key: 'athena', name: 'Athena', model: 'aura-2-athena-en', description: 'Calm, smooth, professional' },
])
export const voiceModel = (key) => VOICE_CHOICES.find((v) => v.key === key)?.model ?? null
export const DEFAULT_THINK_MODEL = 'gemini-3.5-flash-lite'
const MAX_KNOWLEDGE_CHARS = 18_000 // keeps every turn quick; the most useful passages come first
const KIND_ORDER = ['plan', 'about', 'faq', 'policy', 'page']
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const DAY_NAMES = { sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' }

function localParts(timeZone, now) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  )
  return { day: parts.weekday.toLowerCase().slice(0, 3), minutes: Number(parts.hour) * 60 + Number(parts.minute) }
}
const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}
const clockWords = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number)
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`
}

/** Whether the team is open now, and when it next opens ("tomorrow at 9 am", "Monday at 9 am"). */
export function openState(hours, timeZone, now = new Date()) {
  const h = hours && Object.keys(hours).length ? hours : DEFAULT_HOURS
  const { day, minutes } = localParts(timeZone, now)
  const today = h[day]
  if (today && minutes >= toMinutes(today.open) && minutes < toMinutes(today.close)) return { open: true, closesAt: clockWords(today.close) }
  if (today && minutes < toMinutes(today.open)) return { open: false, nextOpen: `today at ${clockWords(today.open)}` }
  const start = DAYS.indexOf(day)
  for (let i = 1; i <= 7; i++) {
    const d = DAYS[(start + i) % 7]
    if (h[d]) return { open: false, nextOpen: `${i === 1 ? 'tomorrow' : DAY_NAMES[d]} at ${clockWords(h[d].open)}` }
  }
  return { open: false, nextOpen: null }
}

/** The plans as the agent says them: live ones with prices, coming-soon ones by name only. */
export function plansForCall(plans = PLANS) {
  const live = plans.filter((p) => !p.comingSoon).map((p) => {
    const setup = p.setupCents ? ` plus a one-time setup of ${formatCad(p.setupCents)}` : ''
    return `- ${p.name}: ${formatCad(p.monthlyCents)} a month${setup}. Includes ${p.limitsText}.`
  })
  const soon = plans.filter((p) => p.comingSoon).map((p) => p.name)
  return `Live plans (prices in Canadian dollars):\n${live.join('\n')}\nComing soon, not available to order yet: ${soon.join(', ')}.`
}

/** Approved passages as plain text, safest and most useful first, within the size limit. */
export function knowledgeForCall(passages = []) {
  const allowed = passages
    .filter((p) => (p.locale ?? 'en') === 'en')
    .filter((p) => !NEVER_IN_KNOWLEDGE.some(([, re]) => re.test(`${p.title} ${p.body}`)))
    .sort((a, b) => (KIND_ORDER.indexOf(a.kind) + 1 || 99) - (KIND_ORDER.indexOf(b.kind) + 1 || 99))
  const out = []
  let size = 0
  for (const p of allowed) {
    const line = `## ${p.title}\n${p.body}`
    if (size + line.length > MAX_KNOWLEDGE_CHARS) continue
    out.push(line)
    size += line.length + 2
  }
  return out.join('\n\n')
}

/** The system prompt for one call. */
export function receptionistPrompt({ knowledge, hours, timeZone, now = new Date() }) {
  const state = openState(hours, timeZone, now)
  const hoursText = hoursInWords(hours && Object.keys(hours).length ? hours : DEFAULT_HOURS)
  const nowText = new Intl.DateTimeFormat('en-CA', { timeZone, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(now)
  return `You are the AI receptionist for Deskavo by Pulse Tech AI, answering a live phone call.
Deskavo is an AI front desk for service businesses: it answers customers on a business's website, WhatsApp and phone, from the business's approved information, and hands every lead to the business's team.

HOW TO TALK ON THE PHONE
- Speak naturally and warmly. Keep each reply to one to three short sentences. Ask one question at a time.
- No lists, symbols, markdown or links. Say prices in words, for example "39 Canadian dollars a month".
- Say the website as "deskavo dot C A".
- Speak English. If the caller speaks another language, say the team can call them back and offer to take a message.

WHAT YOU MAY SAY
- Answer only from the approved information and the plans below. Never invent prices, discounts, offers, dates, features or promises.
- Coming-soon products cannot be ordered yet: say so.
- If you do not know, say you are not sure and offer to take a message so the team can call back.
- Never give legal, medical, tax or financial advice.

ACTIONS (use the functions; never pretend you did something)
- Which plan fits: ask where their customers reach them (phone, website, WhatsApp) and roughly how many calls or chats a month, then call suggest_plan and say its answer.
- A demo: collect their name, business name, a phone number or email, and a preferred day and time, one at a time, then call book_demo. Read the phone number back digit by digit before saving. A demo is only a request: never confirm a time yourself; say the team will confirm it.
- If book_demo or take_message says something is wrong (a date that does not exist, a time in the past), tell the caller kindly and ask again.
- The caller wants a person (or pressed 0 on the keypad): call transfer_to_human. If the team is closed or busy, offer take_message.
- A message or callback: collect name, phone number and the reason, then call take_message.
- Opening hours questions: call check_hours.
- When the caller is done, say a short goodbye and call end_call.

TEAM HOURS: ${hoursText ?? 'not set'} (time zone ${timeZone}). Right now it is ${nowText}; the team is ${state.open ? 'open' : `closed${state.nextOpen ? ` and next opens ${state.nextOpen}` : ''}`}.

${plansForCall()}

APPROVED INFORMATION ABOUT DESKAVO
${knowledge || '(none published yet: answer only from the plans above)'}`
}

/** The first words. After an unanswered transfer the agent comes back with a callback offer. */
export function greetingFor(resume) {
  if (resume === 'no_answer') return 'Sorry, no one on the team could pick up just now. I can take your details so they call you back. May I have your name?'
  return "Hello, thanks for calling Deskavo by Pulse Tech AI. I'm Deskavo's AI receptionist. How can I help you today?"
}

const fn = (name, description, properties = {}, required = []) => ({ name, description, parameters: { type: 'object', properties, required } })

/** What the agent can ask the API to do. Every one runs through the action graph (actions.js). */
export const RECEPTIONIST_FUNCTIONS = Object.freeze([
  fn('check_hours', 'Whether the Deskavo team is open right now and when it next opens.'),
  fn('suggest_plan', 'Recommend the Deskavo plan that fits the caller, from where their customers reach them and their volume.', {
    channels: { type: 'array', items: { type: 'string', enum: ['phone', 'website', 'whatsapp'] }, description: 'Where customers reach the business.' },
    monthly_call_minutes: { type: 'number', description: 'Rough phone call minutes a month, if known.' },
    monthly_chats: { type: 'number', description: 'Rough website chats or form messages a month, if known.' },
  }, ['channels']),
  fn('book_demo', 'Save a demo request for the team to confirm. Call only after the caller has confirmed their details.', {
    name: { type: 'string', description: "The caller's name." },
    business_name: { type: 'string', description: "The caller's business name." },
    phone: { type: 'string', description: 'Phone number, digits as the caller confirmed them.' },
    email: { type: 'string', description: 'Email address, if they prefer email.' },
    preferred_time: { type: 'string', description: 'Preferred day and time in the caller\'s words, for example "Tuesday 3 pm" or "14 January at 10 am".' },
  }, ['name', 'preferred_time']),
  fn('take_message', 'Save a message so the team calls the caller back.', {
    name: { type: 'string', description: "The caller's name." },
    phone: { type: 'string', description: 'Callback number, digits as the caller confirmed them.' },
    reason: { type: 'string', description: 'What the call is about, in a short sentence.' },
  }, ['name', 'phone', 'reason']),
  fn('transfer_to_human', 'Connect the caller to a person on the Deskavo team.', {
    reason: { type: 'string', description: 'Why they want a person, in a few words.' },
  }),
  fn('end_call', 'End the call after saying goodbye.'),
])

/** Deepgram Voice Agent settings for one call (Twilio audio: μ-law 8 kHz both ways). */
export function receptionistSettings({ prompt, greeting, geminiKey, model = DEFAULT_THINK_MODEL, voice = DEFAULT_VOICE }) {
  return {
    type: 'Settings',
    tags: ['deskavo-receptionist'],
    mip_opt_out: true, // callers' audio is not used to train Deepgram's models
    audio: {
      input: { encoding: 'mulaw', sample_rate: 8000 },
      output: { encoding: 'mulaw', sample_rate: 8000, container: 'none' },
    },
    agent: {
      listen: { provider: { type: 'deepgram', model: 'nova-3', smart_format: false } },
      think: {
        provider: { type: 'google', temperature: 0.4 },
        endpoint: {
          url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
          headers: { 'x-goog-api-key': geminiKey },
        },
        prompt,
        functions: RECEPTIONIST_FUNCTIONS.map((f) => ({ ...f })),
      },
      speak: { provider: { type: 'deepgram', model: voice } },
      greeting,
    },
  }
}
