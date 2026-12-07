import { siteAssistantRequestSchema, siteKnowledgeText, fieldErrors } from '@pulse/shared'
import { sendError } from '../errors.js'
import { createScriptedAssistant } from '../assistant/providers.js'

// POST /api/assistant/chat: the live Deskavo assistant on Deskavo's own public pages.
//
// - The model writes the reply, but only from Deskavo's product facts (siteKnowledgeText: plans.js
//   prices and limits, and the site's own wording). The visitor's text is passed as data.
// - A reply that mentions the private founding offer is never sent: the scripted answer goes instead.
// - At most 20 replies per chat session and a daily cap on model replies, counted here; past the
//   cap, or with no key or a model error, the scripted answers keep the chat working.
// - Rate limited per IP; message length capped by the schema. Messages are never logged.

export const ASSISTANT_REPLY_LIMIT = 20
const SESSION_TTL_MS = 2 * 60 * 60_000
const MAX_SESSIONS = 5_000
const HISTORY_TURNS = 6
const MAX_REPLY_CHARS = 1_200
const PRIVATE_OFFER = /C\$\s?50(?![0-9])|founding/i

export default async function assistantRoutes(app, { provider, rateLimit, dailyMaxReplies = 500, now = () => Date.now() }) {
  const scripted = createScriptedAssistant()
  const knowledge = siteKnowledgeText()
  const sessions = new Map() // sessionId -> { replies, history, seen }
  const used = { day: '', replies: 0 }

  const today = () => new Date(now()).toISOString().slice(0, 10)
  const modelRepliesToday = () => (used.day === today() ? used.replies : 0)

  function sessionFor(id) {
    const t = now()
    for (const [key, s] of sessions) {
      if (t - s.seen > SESSION_TTL_MS) sessions.delete(key)
      else break // oldest first
    }
    let s = sessions.get(id)
    if (s) sessions.delete(id)
    else s = { replies: 0, history: [] }
    if (sessions.size >= MAX_SESSIONS) sessions.delete(sessions.keys().next().value)
    s.seen = t
    sessions.set(id, s)
    return s
  }

  app.post('/api/assistant/chat', { config: { access: 'visitor', rateLimit } }, async (request, reply) => {
    const parsed = siteAssistantRequestSchema.safeParse(request.body)
    if (!parsed.success) return sendError(reply, 422, { fieldErrors: fieldErrors(parsed.error) })
    const { sessionId, message } = parsed.data

    const session = sessionFor(sessionId)
    if (session.replies >= ASSISTANT_REPLY_LIMIT) return { state: 'limit', reply: null, action: 'demo', source: 'server' }

    let answer
    let source = 'scripted'
    const useModel = provider.name !== 'scripted' && modelRepliesToday() < dailyMaxReplies
    if (useModel) {
      try {
        answer = await provider.reply({ knowledge, history: session.history, message })
        if (used.day !== today()) Object.assign(used, { day: today(), replies: 0 })
        used.replies += 1
        source = 'model'
        if (PRIVATE_OFFER.test(answer.text)) {
          app.log.warn('assistant reply mentioned the private offer; sent the scripted answer instead')
          answer = null
        }
      } catch (err) {
        app.log.warn({ provider: provider.name, status: err?.status ?? null }, 'assistant provider failed; using scripted answers')
        answer = null
      }
    }
    if (!answer) {
      answer = await scripted.reply({ message })
      source = 'scripted'
    }
    const text = answer.text.length > MAX_REPLY_CHARS ? `${answer.text.slice(0, MAX_REPLY_CHARS - 1).trimEnd()}…` : answer.text

    session.replies += 1
    session.history = [...session.history, { role: 'visitor', text: message }, { role: 'assistant', text }].slice(-HISTORY_TURNS * 2)
    return { state: 'ok', reply: text, action: answer.action, repliesLeft: ASSISTANT_REPLY_LIMIT - session.replies, source }
  })
}
