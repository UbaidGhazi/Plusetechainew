import { VOICE_MENU_ATTEMPTS, VOICE_NUMBER_ATTEMPTS, VOICE_PROMPTS, callbackNumber, matchFaq, menuChoice, wantsCallback } from '@pulse/shared'
import { BUSINESSES, businessById } from '../demoData.js'

// The receptionist demo's call flow (handoff pages 4-5), with the same wording as the real phone
// line (packages/shared/voice.js). Pure functions: the page keeps the call and speaks the lines.
//
//   menu    a plain keypad menu, not AI. Nothing is collected. One retry, then the neutral
//           fallback ends the call.
//   faq     the AI receptionist for the chosen business: approved FAQ answers only. Anything
//           else (prices, advice, availability, unknown) becomes a callback request.
//   name → number → reason → done: the callback request lands in that business's inbox only.

export const NAMES = BUSINESSES.map((b) => b.name)
const NAME_MAX = 80
const REASON_MAX = 300

/** A new call: the menu is read out. */
export const startCall = () => ({ stage: 'menu', misses: 0, businessId: null, caller: {}, say: [VOICE_PROMPTS.menu(NAMES)] })

/**
 * The call after one caller input (a key, typed or spoken text).
 * Returns the next call with `say` (lines to read out). In the faq stage, `needsAnswer: true`
 * means the page must fetch an answer and then call answered().
 */
export function advance(call, input) {
  const text = String(input ?? '').trim()
  const next = { ...call, say: [], needsAnswer: false }
  switch (call.stage) {
    case 'menu': {
      const i = menuChoice(text, NAMES)
      if (i !== null) {
        const b = BUSINESSES[i]
        return { ...next, stage: 'faq', businessId: b.id, say: [VOICE_PROMPTS.welcome(b.name, b.hours)] }
      }
      const misses = call.misses + 1
      if (misses >= VOICE_MENU_ATTEMPTS) return { ...next, misses, stage: 'ended', outcome: 'unclear', say: [VOICE_PROMPTS.menuUnclear()] }
      return { ...next, misses, say: [VOICE_PROMPTS.menuRetry(NAMES)] }
    }
    case 'faq':
      if (wantsCallback(text)) return { ...next, stage: 'name', say: [VOICE_PROMPTS.askName(true)] }
      return { ...next, needsAnswer: true }
    case 'name':
      if (!text) return { ...next, say: [VOICE_PROMPTS.askName(true)] }
      return { ...next, stage: 'number', misses: 0, caller: { ...call.caller, name: text.slice(0, NAME_MAX) }, say: [VOICE_PROMPTS.askNumber()] }
    case 'number': {
      const number = callbackNumber(text)
      if (number) return { ...next, stage: 'reason', caller: { ...call.caller, number }, say: [VOICE_PROMPTS.askReason()] }
      const misses = call.misses + 1
      if (misses >= VOICE_NUMBER_ATTEMPTS) return { ...next, misses, stage: 'ended', outcome: 'no-number', caller: {}, say: [VOICE_PROMPTS.noNumber()] }
      return { ...next, misses, say: [VOICE_PROMPTS.askNumberAgain()] }
    }
    case 'reason': {
      if (!text) return { ...next, say: [VOICE_PROMPTS.askReason()] }
      const b = businessById(call.businessId)
      return { ...next, stage: 'ended', outcome: 'callback', caller: { ...call.caller, reason: text.slice(0, REASON_MAX) }, say: [VOICE_PROMPTS.done(b.name)] }
    }
    default:
      return next
  }
}

/** The call after the FAQ answer arrived: the approved answer, or a callback request instead. */
export function answered(call, reply) {
  if (reply.kind === 'answer') return { ...call, needsAnswer: false, say: [reply.text, VOICE_PROMPTS.anythingElse()] }
  return { ...call, needsAnswer: false, stage: 'name', say: [VOICE_PROMPTS.askName(false)] }
}

/** Scripted answers for one business, used when the API is not there. */
export function scriptedCallReply(businessId) {
  const faqs = businessById(businessId)?.faqs ?? []
  return (message) => {
    const text = matchFaq(message, faqs)
    return text ? { kind: 'answer', text } : { kind: 'handoff' }
  }
}

/** "5550100123" → "(555) 010-0123"; other lengths stay as digits. */
export function formatNumber(digits) {
  const d = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : digits
}

/** Billed minutes for a call: started minutes from the business pick, at least one. */
export const callMinutes = (ms) => Math.max(1, Math.ceil(ms / 60_000))

/**
 * "Hear a sample call": a pre-written after-hours call to the auto shop that becomes a callback
 * request. Sample data. Speakers: menu (the keypad menu), ai (the AI receptionist), caller.
 */
export const SAMPLE_CALL = Object.freeze([
  { who: 'menu', text: VOICE_PROMPTS.menu(NAMES) },
  { who: 'caller', text: '(presses 2)' },
  { who: 'ai', text: VOICE_PROMPTS.welcome('Sample Auto Shop', 'Monday to Saturday, 8 am to 6 pm') },
  { who: 'caller', text: 'Hi, can I drop off my car after hours?' },
  { who: 'ai', text: 'Yes. There is a key drop box by the front door for after-hours drop-off.' },
  { who: 'ai', text: VOICE_PROMPTS.anythingElse() },
  { who: 'caller', text: 'How much would new brakes cost?' },
  { who: 'ai', text: VOICE_PROMPTS.askName(false) },
  { who: 'caller', text: 'Sam Sample.' },
  { who: 'ai', text: VOICE_PROMPTS.askNumber() },
  { who: 'caller', text: '555 010 0123.' },
  { who: 'ai', text: VOICE_PROMPTS.askReason() },
  { who: 'caller', text: 'A quote for new front brakes.' },
  { who: 'ai', text: VOICE_PROMPTS.done('Sample Auto Shop') },
])

export const SPEAKERS = { menu: 'Phone menu', ai: 'AI receptionist', caller: 'Caller' }
