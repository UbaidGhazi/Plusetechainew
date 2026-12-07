import { SITE_ASSISTANT, matchFaq } from '@pulse/shared'
import { demoReply } from '../demos/website/replySource.js'

// The Deskavo assistant's wording and answers. Answers come only from Deskavo's approved answers
// (SITE_ASSISTANT in packages/shared): POST /api/demo/chat with mode 'site' when the API is there,
// otherwise the same word matching in the browser. Pricing questions point to the pricing page
// (no prices in the chat); anything else goes to a person through the demo request form.

export const ASSISTANT_COPY = {
  name: 'Deskavo',
  status: 'Replies within a day',
  intro: 'Ask us anything about Deskavo.',
  greeting: 'Hi there, you’re speaking with Deskavo’s AI assistant. How can I help you today?',
  author: 'Deskavo assistant',
  pricing: 'Prices and what each plan includes are on the pricing page. I don’t quote prices in the chat.',
  handoff: 'I can’t answer that from our approved answers, so a person from our team will follow up. Request a demo and leave your details.',
  limit: 'That’s the most I can answer in one chat. Request a demo and a person will follow up.',
  file: 'I can’t open files here. Keep it handy and share it with our team when they reply.',
  privacy: 'We use what you type only to answer you. Please don’t share health or payment details.',
  mic: 'Your browser may send your voice to its own speech service to turn it into text.',
}

export const ACTIONS = {
  demo: { label: 'Request a demo', href: '/subscriptions#demo' },
  pricing: { label: 'View pricing', href: '/pricing' },
}

const PRICING = /\b(price|prices|pricing|priced|cost|costs|how much|fee|fees|plan|plans|subscription|cheap|expensive|pay)\b/i

/** { kind: 'answer' | 'handoff', text } from Deskavo's approved answers, in the browser. */
export function scriptedSiteReply(message) {
  const answer = matchFaq(message, SITE_ASSISTANT.faqs)
  return answer ? { kind: 'answer', text: answer } : { kind: 'handoff', text: ASSISTANT_COPY.handoff }
}

/**
 * One reply for the chat: { kind: 'answer' | 'pricing' | 'handoff' | 'limit', text, action? }.
 * `ask` is the server call (demoReply by default), replaceable in tests.
 */
export async function assistantReply(message, { sessionId, delay = 0, ask = demoReply } = {}) {
  if (PRICING.test(message)) {
    if (delay) await new Promise((r) => setTimeout(r, delay))
    return { kind: 'pricing', text: ASSISTANT_COPY.pricing, action: ACTIONS.pricing }
  }
  const reply = await ask(message, { sessionId, delay, request: { mode: 'site' }, fallback: scriptedSiteReply })
  if (reply.kind === 'answer') return { kind: 'answer', text: reply.text }
  if (reply.kind === 'limit') return { kind: 'limit', text: ASSISTANT_COPY.limit, action: ACTIONS.demo }
  return { kind: 'handoff', text: ASSISTANT_COPY.handoff, action: ACTIONS.demo }
}
