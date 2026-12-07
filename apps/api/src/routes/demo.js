import { DEMO_REPLY_LIMIT, DEMO_SITE, NEVER_ANSWER, SITE_ASSISTANT, demoBusinessById, demoChatRequestSchema, fieldErrors } from '@pulse/shared'
import { sendError } from '../errors.js'
import { createScriptedDemoProvider } from '../demo/providers.js'

// POST /api/demo/chat: answers for the public website chat and receptionist demos (sample data),
// and for the Deskavo assistant on Deskavo's own pages (mode 'site', Deskavo's approved answers).
//
// - Answers come only from the approved sample FAQs: the website's 25, or the chosen receptionist
//   business's own (mode 'receptionist' + businessId). The provider picks one, the reply is its approved
//   text word for word. Prices, availability, advice and anything else hand off to a person.
// - At most 10 replies per demo session, counted here, not in the browser.
// - Rate limited per IP; message length capped by the schema; tokens capped by the provider.
// - A daily cost cap: once today's model spend reaches it, the scripted provider answers instead.
// - No key, a model error or the cap: the scripted provider, so the demo always works.
// - No personal data in logs: messages are never logged.

/** Claude Haiku 5.5 list prices, US$ per token (input $0.10 / output $0.50 per million). */
const PRICE = { input: 0.1 / 1e6, output: 0.5 / 1e6 }
const SESSION_TTL_MS = 2 * 60 * 60_000
const MAX_SESSIONS = 5_000
const HISTORY = 3

export default async function demoRoutes(app, { provider, rateLimit, dailyBudgetUsd = 1, now = () => Date.now() }) {
  const scripted = createScriptedDemoProvider()
  const sessions = new Map() // sessionId -> { replies, history, seen }
  const spend = { day: '', usd: 0 }

  const today = () => new Date(now()).toISOString().slice(0, 10)
  const spentToday = () => (spend.day === today() ? spend.usd : 0)
  const addSpend = (usage) => {
    if (!usage) return
    if (spend.day !== today()) Object.assign(spend, { day: today(), usd: 0 })
    spend.usd += usage.inputTokens * PRICE.input + usage.outputTokens * PRICE.output
  }

  function sessionFor(id) {
    const t = now()
    for (const [key, s] of sessions) {
      if (t - s.seen > SESSION_TTL_MS) sessions.delete(key)
      else break // oldest first: the rest are newer
    }
    let s = sessions.get(id)
    if (s) sessions.delete(id) // re-insert below to keep the oldest first
    else s = { replies: 0, history: [] }
    if (sessions.size >= MAX_SESSIONS) sessions.delete(sessions.keys().next().value)
    s.seen = t
    sessions.set(id, s)
    return s
  }

  app.post('/api/demo/chat', { config: { access: 'visitor', rateLimit } }, async (request, reply) => {
    const parsed = demoChatRequestSchema.safeParse(request.body)
    if (!parsed.success) return sendError(reply, 422, { fieldErrors: fieldErrors(parsed.error) })
    const { mode, sessionId, message } = parsed.data
    const faqs = mode === 'receptionist' ? demoBusinessById(parsed.data.businessId).faqs : mode === 'site' ? SITE_ASSISTANT.faqs : DEMO_SITE.faqs

    const session = sessionFor(sessionId)
    if (session.replies >= DEMO_REPLY_LIMIT) return { state: 'limit', reply: null, repliesLeft: 0, source: 'server' }

    let index = null
    let source = 'rule'
    if (!NEVER_ANSWER.test(message)) {
      const useModel = provider.name !== 'scripted' && spentToday() < dailyBudgetUsd
      try {
        const picked = await (useModel ? provider : scripted).pickFaq({ faqs, message, history: session.history })
        addSpend(picked.usage)
        index = picked.index
        source = useModel ? 'model' : 'scripted'
      } catch (err) {
        app.log.warn({ provider: provider.name, status: err?.status ?? null }, 'demo provider failed; using scripted answers')
        index = (await scripted.pickFaq({ faqs, message })).index
        source = 'scripted'
      }
    }

    session.replies += 1
    session.history = [...session.history, message].slice(-HISTORY)
    const repliesLeft = DEMO_REPLY_LIMIT - session.replies
    return index === null
      ? { state: 'handoff', reply: null, repliesLeft, source }
      : { state: 'ok', reply: faqs[index].answer, repliesLeft, source }
  })
}
