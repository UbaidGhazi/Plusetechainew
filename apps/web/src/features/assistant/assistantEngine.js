import { SITE_ASSISTANT, matchFaq } from '@pulse/shared'

// The Deskavo assistant's wording and answers. Live replies come from Deskavo's website agent,
// POST /api/agent/messages (docs/agent.md): it answers only from Deskavo's approved information,
// recommends a plan, and takes demo requests in the chat. Any AI key stays on the server. When the
// API isn't there (the static site) or fails, the browser falls back to Deskavo's approved answers.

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
  privacy: 'Replies come from Deskavo’s approved information and may be written by AI (Google Gemini), so what you type may be sent to Google. Please don’t share health or payment details.',
  mic: 'Your browser may send your voice to its own speech service to turn it into text.',
}

export const ACTIONS = {
  demo: { label: 'Request a demo', href: '/subscriptions#demo' },
  pricing: { label: 'View pricing', href: '/pricing' },
  signin: { label: 'Sign in', href: '/login' },
}

// With the live agent, "Request a demo" asks for it in the chat instead of leaving the page.
const AGENT_ACTIONS = { ...ACTIONS, demo: { label: 'Request a demo', say: 'I would like to book a demo' } }

const chats = new Map() // the panel's session id -> the agent's chat id

const PRICING = /\b(price|prices|pricing|priced|cost|costs|how much|fee|fees|plan|plans|subscription|cheap|expensive|pay)\b/i

/** The browser's own answer when the API isn't there: approved answers, the pricing page, or a person. */
export function scriptedSiteReply(message) {
  if (PRICING.test(message)) return { kind: 'pricing', text: ASSISTANT_COPY.pricing, action: ACTIONS.pricing }
  const answer = matchFaq(message, SITE_ASSISTANT.faqs)
  return answer ? { kind: 'answer', text: answer } : { kind: 'handoff', text: ASSISTANT_COPY.handoff, action: ACTIONS.demo }
}

/** One message to the website agent. Throws when the API isn't there or answers oddly. */
export async function askAssistant(message, { sessionId }) {
  const chatId = chats.get(sessionId)
  const res = await fetch('/api/agent/messages', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...(chatId ? { chatId } : {}), messageId: crypto.randomUUID(), text: message }),
  })
  if (!res.ok) throw new Error(`assistant ${res.status}`)
  const body = await res.json()
  if (typeof body.chatId === 'string') chats.set(sessionId, body.chatId)
  if (body.state === 'limit') return { kind: 'limit', text: ASSISTANT_COPY.limit, action: ACTIONS.demo }
  const r = body.reply
  if (body.state !== 'ok' || typeof r?.text !== 'string') throw new Error('unexpected assistant reply')
  // A page link only when it is one of the site's own pages.
  const link = typeof r.link?.href === 'string' && /^\/[a-z0-9/#-]*$/i.test(r.link.href) ? { href: r.link.href, title: String(r.link.title ?? '') } : null
  const offer = offerOf(r.offer)
  return { kind: r.kind, text: r.text, ...(AGENT_ACTIONS[r.action] ? { action: AGENT_ACTIONS[r.action] } : {}), ...(link ? { link } : {}), ...(offer ? { offer } : {}) }
}

/** The "book a demo or an appointment" line and its two buttons, when the reply has a well-formed one. */
function offerOf(o) {
  if (typeof o?.text !== 'string' || !Array.isArray(o.buttons)) return null
  const buttons = o.buttons.slice(0, 2).filter((b) => typeof b?.label === 'string' && typeof b?.say === 'string' && b.say.length <= 100)
  return buttons.length ? { text: o.text, buttons: buttons.map((b) => ({ label: b.label, say: b.say })) } : null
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
