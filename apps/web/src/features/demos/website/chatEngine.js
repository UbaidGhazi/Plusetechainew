import { DEMO_REPLY_LIMIT, matchFaq } from '@pulse/shared'
import { SITE } from '../demoData.js'

// The website chat demo's answers. Scripted: the approved answer for a matching FAQ, otherwise a
// handoff to a person (unknown questions, prices, availability, advice). The same wording as the
// real chat widget (apps/widget/src/ChatPanel.jsx).

/** Most AI replies in one chat session; the next message gets the contact form instead. */
export const REPLY_LIMIT = DEMO_REPLY_LIMIT

export const CHAT_COPY = {
  greeting: `Hi! I'm the AI assistant for ${SITE.name}. I can answer common questions from approved answers. For anything else, I'll pass you to a person.`,
  handoff: "I can't answer that from the approved answers, so a person will follow up. Leave your details below.",
  limit: "That's the most I can answer in one chat. Leave your details and a person will follow up.",
  fallback: "Chat isn't available right now. Leave your details and a person will follow up.",
}

export const FORM_INTRO = {
  handoff: 'A person will reply; the assistant does not answer prices, availability or advice.',
  limit: 'A person will reply to your question.',
  fallback: 'A person will reply to your question.',
}

/** { kind: 'answer' | 'handoff', text } for one visitor message, from the 25 sample FAQs only. */
export function scriptedReply(message, faqs = SITE.faqs) {
  const answer = matchFaq(message, faqs)
  return answer ? { kind: 'answer', text: answer } : { kind: 'handoff', text: CHAT_COPY.handoff }
}
