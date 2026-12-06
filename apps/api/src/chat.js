import { matchFaq } from '@pulse/shared'

/**
 * Answer providers for the chat widget (spec 10). A provider gets the visitor's message and the
 * business's live approved FAQs, and returns the approved answer text, or null to hand the
 * visitor to a person. It must never write its own wording about prices, availability or advice.
 * Throwing means the service failed: the widget then shows the contact form.
 *
 * The FAQ provider matches approved answers word for word; no AI service or key is involved.
 * A model-backed provider can replace it later behind the same interface.
 */
export function createFaqChatProvider() {
  return {
    name: 'faq',
    async answer({ message, faqs }) {
      return matchFaq(message, faqs)
    },
  }
}

/** For tests: a provider whose service is down. */
export function createBrokenChatProvider() {
  return {
    name: 'broken',
    async answer() {
      throw new Error('chat provider unavailable')
    },
  }
}
