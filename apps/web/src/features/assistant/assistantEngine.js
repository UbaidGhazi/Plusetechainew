import { SITE_ASSISTANT, matchFaq } from '@pulse/shared'
import { ASSISTANT_NAME } from '@pulse/shared/siteCopy/freeDemos.js'

// The Deskavo assistant's wording and answers. Live replies come from Deskavo's website agent,
// POST /api/agent/messages (docs/agent.md): it answers only from Deskavo's approved information,
// recommends a plan, and takes demo requests in the chat. Any AI key stays on the server. When the
// API isn't there (the static site) or fails, the browser falls back to Deskavo's approved answers.

export const ASSISTANT_COPY = {
  name: ASSISTANT_NAME,
  status: 'AI assistant',
  intro: 'Ask us anything about Deskavo.',
  greeting: `Hi, I’m ${ASSISTANT_NAME}, Deskavo’s AI assistant. What kind of business do you run?`,
  author: `${ASSISTANT_NAME}, AI assistant`,
  pricing: 'Prices and what each plan includes are on the pricing page.',
  handoff: 'I can’t answer that from our approved answers, so a person from our team will follow up. Request a demo and leave your details.',
  limit: 'That’s the most I can answer in one chat. Request a demo and a person will follow up.',
  file: 'I couldn’t open that file just now. Tell me in a few words what it shows and I’ll help from there.',
  privacy: 'AI writes these replies: what you type, say or attach may be sent to OpenAI, Google or Groq. Files and recordings are not saved. Please don’t share health or payment details.',
  mic: 'Your browser may send your voice to its own speech service to turn it into text.',
}

export const ACTIONS = {
  demo: { label: 'Request a demo', href: '/demo' },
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

const post = (path, body) =>
  fetch(path, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

/** A file or recording as base64, without the "data:...;base64," in front. */
const base64Of = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '')
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })

/** The words of a recording: { text, language }. Throws when the server cannot listen. */
export async function hearVoice(blob) {
  const res = await post('/api/agent/voice', { mime: blob.type, data: await base64Of(blob) })
  if (!res.ok) throw new Error(`voice ${res.status}`)
  const body = await res.json()
  return { text: String(body.text ?? '').trim(), language: body.language }
}

/** Shows the agent a picture, PDF or text file; its reply comes back like any other. */
export async function sendFile(file, { sessionId }) {
  try {
    return await ask('/api/agent/files', { name: file.name.slice(-120), mime: file.type, data: await base64Of(file) }, sessionId)
  } catch {
    return { kind: 'file', text: ASSISTANT_COPY.file }
  }
}

/** One message to the website agent. Throws when the API isn't there or answers oddly. */
export const askAssistant = (message, { sessionId }) => ask('/api/agent/messages', { text: message }, sessionId)

async function ask(path, content, sessionId) {
  const chatId = chats.get(sessionId)
  const res = await post(path, { ...(chatId ? { chatId } : {}), messageId: crypto.randomUUID(), ...content })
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
