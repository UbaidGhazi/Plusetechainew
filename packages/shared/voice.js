// Phone receptionist (plan Section 9, handoff pages 4-6): what callers hear, and how their input
// is read. Shared so the API, the simulator and tests use the same wording. Pure JS, no Node APIs.
//
// The menu is a plain keypad/speech menu, not AI: nothing is billed and no contact details are
// asked for until the caller has picked a business. Wording stays neutral; the menu names the
// businesses, everything else comes from that business's own approved FAQs and hours.
import { z } from 'zod'

/** Most minutes one call may hold of a business's allowance at a time (see voice route). */
export const VOICE_MAX_CALL_MINUTES = 10
/** Ask for the business at most this many times, then end the call without collecting anything. */
export const VOICE_MENU_ATTEMPTS = 2
/** Ask for a callback number at most this many times. */
export const VOICE_NUMBER_ATTEMPTS = 2
/** Provider and Pulse session lengths may differ by this much before it is flagged. */
export const VOICE_RECONCILE_TOLERANCE_SECONDS = 5

export const VOICE_EVENT_TYPES = Object.freeze(['call.started', 'call.input', 'call.ended', 'session.failed', 'usage.reported'])

const NUMBER_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']

/**
 * The menu option the caller picked (0-based), or null when it is unclear.
 * Accepts a key press ("1"), the number said aloud ("one", "option two") or one business name.
 */
export function menuChoice(input, names) {
  const text = String(input ?? '').trim().toLowerCase()
  if (!text) return null
  if (/^\d$/.test(text)) {
    const i = Number(text) - 1
    return i >= 0 && i < names.length ? i : null
  }
  const said = text.split(/[^a-z0-9]+/).filter(Boolean)
  const byNumber = said.map((w) => NUMBER_WORDS.indexOf(w)).filter((i) => i >= 0 && i < names.length)
  const byName = names.map((n, i) => (text.includes(n.toLowerCase()) ? i : -1)).filter((i) => i >= 0)
  const picks = [...new Set([...byNumber, ...byName])]
  return picks.length === 1 ? picks[0] : null
}

/** A callback number from keypad digits or speech, or null when it is not a usable number. */
export function callbackNumber(input) {
  const text = String(input ?? '')
  let digits = text.replace(/\D/g, '')
  if (!digits) {
    const said = text.toLowerCase().split(/[^a-z]+/)
    digits = said.map((w) => ({ zero: '0', oh: '0', ...Object.fromEntries(NUMBER_WORDS.map((n, i) => [n, String(i + 1)])) })[w] ?? '').join('')
  }
  return digits.length >= 10 && digits.length <= 15 ? digits : null
}

const DAY_NAMES = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' }
const clock = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number)
  const suffix = h < 12 ? 'am' : 'pm'
  const h12 = h % 12 || 12
  return m ? `${h12}:${String(m).padStart(2, '0')} ${suffix}` : `${h12} ${suffix}`
}

/** Opening hours in words, grouping days with the same hours: "Monday to Friday, 9 am to 5 pm". */
export function hoursInWords(hours) {
  const days = Object.keys(DAY_NAMES)
  const groups = []
  for (const day of days) {
    const h = hours?.[day]
    const key = h ? `${clock(h.open)} to ${clock(h.close)}` : null
    const last = groups.at(-1)
    if (key && last?.key === key && last.end === days[days.indexOf(day) - 1]) last.end = day
    else if (key) groups.push({ key, start: day, end: day })
  }
  if (!groups.length) return null
  return groups
    .map((g) => `${DAY_NAMES[g.start]}${g.end !== g.start ? ` to ${DAY_NAMES[g.end]}` : ''}, ${g.key}`)
    .join('; ')
}

const list = (names) => names.map((n, i) => `press ${i + 1} for ${n}`).join(', ')

export const VOICE_PROMPTS = Object.freeze({
  menu: (names) => `Thanks for calling. This line is answered by an AI receptionist. Please ${list(names)}.`,
  menuRetry: (names) => `Sorry, I didn't catch that. Please ${list(names)}.`,
  // Neutral fallback when the caller cannot pick a business: no business is guessed and nothing
  // is collected. Placeholder wording until the client approves it.
  menuUnclear: () => "Sorry, we couldn't tell which business you need. Please call again. Goodbye.",
  unavailable: () => 'Sorry, this number is not taking calls right now. Please try again later. Goodbye.',
  welcome: (name, hours) =>
    `You're through to the AI receptionist for ${name}.${hours ? ` Our hours are ${hours}.` : ''} You can ask a question, or say "callback" to leave a message for the team.`,
  anythingElse: () => 'Anything else? Ask another question, or say "callback" to leave a message.',
  askName: (answered) =>
    `${answered ? '' : "I can't answer that, but "}I can take a message so the team can call you back. What's your name?`,
  askNumber: () => "Thanks. What's the best number to call you back on, including the area code?",
  askNumberAgain: () => 'Sorry, please say or key in the full number, including the area code.',
  noNumber: () => "Sorry, I couldn't get a callback number. Please call again. Goodbye.",
  askReason: () => "Briefly, what's the call about?",
  done: (name) => `Thanks. The ${name} team will call you back. Goodbye.`,
  voicemail: (name) => `Connecting you to voicemail for ${name}. Please leave a message after the tone.`,
  noFallback: (name) => `Sorry, ${name} can't take calls right now. Please try again later. Goodbye.`,
  timeUp: (name) => `Sorry, I need to stop here. Connecting you to voicemail for ${name}.`,
})

/** True when the caller asked to leave a message rather than ask a question. */
export const wantsCallback = (text) => /\b(call ?back|message|someone|person|human|staff|team)\b/i.test(String(text ?? ''))

const id = z.string().trim().min(1).max(100).regex(/^[\w:.-]+$/)
/**
 * A provider event after the provider adapter has turned it into Pulse's shape. The adapter
 * signs the raw body (see @pulse/voice); `id` is stable across retries of the same event.
 */
export const voiceEventSchema = z.object({
  id,
  type: z.enum(VOICE_EVENT_TYPES),
  callId: id,
  to: z.string().trim().max(30).optional(), // the number called (call.started)
  input: z.string().max(500).optional(), // keypad digits or recognised speech (call.input)
  reason: z.string().trim().max(100).optional(), // session.failed
  seconds: z.number().int().min(0).max(86_400).optional(), // usage.reported: provider's AI session length
})

export const voiceActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('say'), text: z.string() }),
  z.object({ type: z.literal('gather'), input: z.enum(['digits', 'speech', 'digits_or_speech']) }),
  z.object({ type: z.literal('voicemail'), destination: z.string() }),
  z.object({ type: z.literal('hangup') }),
])
export const voiceResponseSchema = z.object({
  actions: z.array(voiceActionSchema),
  /** Seconds the AI session may still run; the provider ends AI handling after this. */
  aiSecondsLeft: z.number().int().min(0).nullable(),
  duplicate: z.boolean().optional(),
})
