import { SITE_ASSISTANT, matchFaq } from '@pulse/shared'

// The Deskavo assistant's wording and answers. Live replies come from POST /api/assistant/chat:
// the API asks Google Gemini, which answers only from Deskavo's product facts (plans.js prices and
// limits, and the site's own wording); the key never reaches the browser. When the API isn't there
// (the static site) or fails, the browser falls back to Deskavo's approved answers.

export const ASSISTANT_COPY = {
  name: 'Deskavo',
  status: 'Replies instantly',
  intro: 'Ask us anything about Deskavo.',
  greeting: 'Hi there, you’re speaking with Deskavo’s AI assistant. How can I help you today?',
  author: 'Deskavo assistant',
  pricing: 'Prices and what each plan includes are on the pricing page.',
  handoff: 'I can’t answer that from our approved answers, so a person from our team will follow up. Request a demo and leave your details.',
  limit: 'That’s the most I can answer in one chat. Request a demo and a person will follow up.',
  file: 'I can’t open files here. Keep it handy and share it with our team when they reply.',
  privacy: 'Replies are written by AI (Google Gemini) from Deskavo’s product information. What you type is sent to Google to answer you, so please don’t share health or payment details.',
  mic: 'Your browser may send your voice to its own speech service to turn it into text.',
}

export const ACTIONS = {
  demo: { label: 'Request a demo', href: '/subscriptions#demo' },
  pricing: { label: 'View pricing', href: '/pricing' },
}

const PRICING = /\b(price|prices|pricing|priced|cost|costs|how much|fee|fees|plan|plans|subscription|cheap|expensive|pay)\b/i

/** The browser's own answer when the API isn't there: approved answers, the pricing page, or a person. */
export function scriptedSiteReply(message) {
  if (PRICING.test(message)) return { kind: 'pricing', text: ASSISTANT_COPY.pricing, action: ACTIONS.pricing }
  const answer = matchFaq(message, SITE_ASSISTANT.faqs)
  return answer ? { kind: 'answer', text: answer } : { kind: 'handoff', text: ASSISTANT_COPY.handoff, action: ACTIONS.demo }
}

/** One message to the live assistant. Throws when the API isn't there or answers oddly. */
export async function askAssistant(message, { sessionId }) {
  const res = await fetch('/api/assistant/chat', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, message }),
  })
  if (!res.ok) throw new Error(`assistant ${res.status}`)
  const body = await res.json()
  if (body.state === 'limit') return { kind: 'limit', text: ASSISTANT_COPY.limit, action: ACTIONS.demo }
  if (body.state !== 'ok' || typeof body.reply !== 'string') throw new Error('unexpected assistant reply')
  return { kind: 'answer', text: body.reply, ...(ACTIONS[body.action] ? { action: ACTIONS[body.action] } : {}) }
}

/**
 * One reply for the chat: { kind: 'answer' | 'pricing' | 'handoff' | 'limit', text, action? }.
 * `ask` is the server call, replaceable in tests. `delay` keeps the typing dots up for a moment.
 */
export async function assistantReply(message, { sessionId, delay = 0, ask = askAssistant } = {}) {
  const started = Date.now()
  let reply
  try {
    reply = await ask(message, { sessionId })
  } catch {
    reply = scriptedSiteReply(message)
  }
  const left = delay - (Date.now() - started)
  if (left > 0) await new Promise((r) => setTimeout(r, left))
  return reply
}
