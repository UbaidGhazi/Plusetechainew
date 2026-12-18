import { buildAgentGraph } from './graph.js'
import { createChatStore } from './store.js'

// Deskavo's website agent for one business (docs/agent.md): the graph (agent/graph.js), the
// business's published knowledge (agent/knowledge.js) and saved chats (agent/store.js).
//
//   startChat({ locale })                     -> chat id
//   reply({ chatId, messageId, text })        -> { status, reply? } (statuses: agent/store.js)
//
// AI calls are capped per business per day (agent_ai_usage). Past the cap, and whenever the AI is
// off or fails, the agent answers from approved text only, so the chat keeps working.

export const DEFAULT_DAILY_AI_CALLS = 500

export function createSiteAgent({ db, knowledge, models, businessId, outbox = null, dailyAiCalls = DEFAULT_DAILY_AI_CALLS, now = () => Date.now(), timeZone = 'America/Toronto', log = () => {} }) {
  const store = createChatStore(db, { now })
  const today = () => new Date(now()).toISOString().slice(0, 10)

  /** Counts one AI call for today; false once the cap is reached. */
  async function allowModelCall() {
    const { rows } = await db.query(
      `insert into agent_ai_usage (business_id, day, calls) values ($1, $2, 1)
       on conflict (business_id, day) do update set calls = agent_ai_usage.calls + 1
       where agent_ai_usage.calls < $3
       returning calls`,
      [businessId, today(), dailyAiCalls],
    )
    return rows.length > 0
  }

  const graph = buildAgentGraph({
    now,
    timeZone,
    search: (query, locale) => knowledge.search({ businessId, query, locale }),
    chat: models.chat,
    allowModelCall,
    onModelError: (err) => log(`website agent: AI call failed (${err?.status ?? err?.name ?? 'error'}); answered without it`),
  })

  /**
   * Usage (usage.js): a chat counts as one chat session when it gets its first answer, and every
   * answer counts as one reply, like the website chat on subscribers' sites. The event ids make a
   * repeated message count once. Counting never stops the chat on Deskavo's own site.
   */
  async function countUsage(chatId, messageId) {
    const at = new Date(now()).toISOString()
    await db.query(
      `insert into usage_events (business_id, channel_kind, kind, quantity, occurred_at, provider_event_id, session_id)
       values ($1, 'web_chat', 'chat_session', 1, $2, $3, $4), ($1, 'web_chat', 'ai_reply', 1, $2, $5, $4)
       on conflict (provider_event_id) do nothing`,
      [businessId, at, `agent:${chatId}`, chatId, `agent:${chatId}:${messageId}`],
    )
  }

  return {
    store,
    startChat: ({ locale = 'en', state } = {}) => store.startChat({ businessId, locale, state }),
    /**
     * keepRequests (WhatsApp): a demo or appointment request is handed back as result.requests
     * instead of going to the outbox, so the caller puts it on its own lead (no second lead).
     */
    reply: async ({ chatId, messageId, text, keepRequests = false }) => {
      let queued = false
      let requests = []
      let memory = null
      const result = await store.runTurn({
        chatId,
        businessId,
        messageId,
        text,
        turn: async (state) => {
          const out = await graph.invoke({ text, saved: state, channel: keepRequests ? 'whatsapp' : 'web' })
          if (keepRequests) {
            requests = out.outbox ?? []
            memory = out.next?.memory ?? null
            return { reply: out.out, state: out.next, locale: out.locale, outbox: [] }
          }
          queued = Boolean(out.outbox?.length)
          return { reply: out.out, state: out.next, locale: out.locale, outbox: out.outbox ?? [] }
        },
      })
      if (result.status === 'ok') {
        await countUsage(chatId, messageId).catch((err) => log(`website agent: usage not counted (${err?.message ?? 'error'})`))
        // A demo request was saved with this turn: make its lead now rather than at the next timer run.
        if (queued) outbox?.kick()
      }
      return keepRequests ? { ...result, requests, memory } : result
    },
  }
}
