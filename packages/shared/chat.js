// Chat widget answers (spec 10): only from the business's approved FAQs. Questions about prices,
// availability or advice are never answered by the assistant; they go to a person (handoff).
// Shared by the API and the mock API so both answer the same way.

/** Questions the assistant must hand to a person, whatever the FAQs say. */
export const NEVER_ANSWER =
  /\b(price|prices|pricing|cost|costs|how much|fee|fees|quote|discount|availab\w*|free on|open slots?|book me|reserve|advice|advise|recommend|should i|invest\w*|mortgage|legal|lawyer)\b/i

const STOP_WORDS = new Set([
  'what', 'your', 'have', 'does', 'with', 'about', 'there', 'when', 'where', 'which', 'that', 'this',
  'from', 'they', 'will', 'would', 'could', 'should', 'anything', 'please', 'tell', 'know', 'want',
])

const words = (text) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3 && !STOP_WORDS.has(w))

/**
 * The approved answer for a message, or null when a person should reply instead.
 * Picks the FAQ whose question shares the most meaningful words with the message (at least one).
 */
export function matchFaq(message, items = []) {
  if (NEVER_ANSWER.test(message)) return null
  const asked = new Set(words(message))
  if (!asked.size) return null
  let best = null
  let bestScore = 0
  for (const item of items) {
    const score = words(item.question).filter((w) => asked.has(w)).length
    if (score > bestScore) {
      best = item
      bestScore = score
    }
  }
  return best ? best.answer : null
}

export const chatGreeting = (businessName) =>
  `Hi! I'm the AI assistant for ${businessName}. I can answer common questions from approved answers. For anything else, I'll pass you to a person.`
