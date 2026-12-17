// Saved chats for the website agent (migration 012). Everything about a chat lives in Postgres, so
// a chat survives an API restart and works the same on every server.
//
// A turn runs in three parts, so the AI call never holds a database lock (local PGlite runs one
// transaction at a time, so a lock held during a slow AI call would stall every other request):
//   1. read: the chat, its limits, and whether this message ID was already answered
//   2. think: the caller's turn function works out the reply and the next state (the graph)
//   3. write, in one transaction: the message and reply, the new state, and any outbox work. The
//      state is saved only if nobody saved another turn meanwhile (version check); otherwise the
//      turn is refused as busy and the browser can send the message again.
//
// The same message ID with the same text returns the saved reply; with other text it is refused.

export const CHAT_TURN_LIMIT = 30 // visitor messages in one chat
export const CHAT_IDLE_MS = 30 * 60_000 // a chat closes after 30 minutes without a message
export const CHAT_RETENTION_DAYS = 30 // chats and their messages are deleted after this

const DAY_MS = 24 * 60 * 60_000

export function createChatStore(db, { now = () => Date.now() } = {}) {
  const iso = (ms) => new Date(ms).toISOString()

  /** A new chat for this business. Returns its id. */
  /** state: what the chat starts with (WhatsApp carries the visitor's memory into a new chat). */
  async function startChat({ businessId, locale = 'en', state = {} }) {
    const t = now()
    const { rows } = await db.query(
      `insert into agent_chats (business_id, locale, state, created_at, last_seen_at, delete_after)
       values ($1, $2, $3, $4, $4, $5) returning id`,
      [businessId, locale, JSON.stringify(state), iso(t), iso(t + CHAT_RETENTION_DAYS * DAY_MS)],
    )
    return rows[0].id
  }

  /** The chat if it is still open for this business, else null. */
  async function openChat(chatId, businessId) {
    const { rows } = await db.query(
      'select id, business_id, locale, state, turns, version, last_seen_at, delete_after from agent_chats where id = $1 and business_id = $2',
      [chatId, businessId],
    )
    const chat = rows[0]
    if (!chat) return null
    const t = now()
    if (new Date(chat.last_seen_at).getTime() + CHAT_IDLE_MS <= t || new Date(chat.delete_after).getTime() <= t) return null
    return chat
  }

  async function savedReply(chatId, messageId) {
    const { rows } = await db.query('select visitor_text, reply from agent_messages where chat_id = $1 and message_id = $2', [chatId, messageId])
    return rows[0] ?? null
  }

  const repeatOf = (saved, text) => (saved.visitor_text === text ? { status: 'repeat', reply: saved.reply } : { status: 'conflict' })

  /**
   * One visitor message. `turn(state, chat)` returns { reply, state, locale?, outbox?: [{ kind, payload }] }.
   * Returns { status: 'ok' | 'repeat', reply } or { status: 'gone' | 'conflict' | 'limit' | 'busy' }.
   */
  async function runTurn({ chatId, businessId, messageId, text, turn }) {
    const chat = await openChat(chatId, businessId)
    if (!chat) return { status: 'gone' }
    const saved = await savedReply(chatId, messageId)
    if (saved) return repeatOf(saved, text)
    if (chat.turns >= CHAT_TURN_LIMIT) return { status: 'limit' }

    const result = await turn(chat.state, chat)

    return db.transaction(async (tx) => {
      // The same message may have been answered by a parallel request while this one was thinking.
      const { rows: again } = await tx.query('select visitor_text, reply from agent_messages where chat_id = $1 and message_id = $2', [chatId, messageId])
      if (again[0]) return repeatOf(again[0], text)

      const t = iso(now())
      const updated = await tx.query(
        `update agent_chats set state = $3, locale = $4, turns = turns + 1, version = version + 1, last_seen_at = $5
         where id = $1 and version = $2 returning turns`,
        [chatId, chat.version, JSON.stringify(result.state ?? {}), result.locale ?? chat.locale, t],
      )
      if (!updated.rows[0]) return { status: 'busy' }
      await tx.query(
        'insert into agent_messages (chat_id, message_id, position, visitor_text, reply, created_at) values ($1, $2, $3, $4, $5, $6)',
        [chatId, messageId, updated.rows[0].turns, text, JSON.stringify(result.reply), t],
      )
      for (const item of result.outbox ?? []) {
        await tx.query(
          `insert into agent_outbox (chat_id, business_id, kind, payload, created_at, due_at) values ($1, $2, $3, $4, $5, $5)
           on conflict (chat_id, kind) do nothing`,
          [chatId, businessId, item.kind, JSON.stringify(item.payload), t],
        )
      }
      return { status: 'ok', reply: result.reply }
    })
  }

  /** The chat's messages, oldest first (for the lead's transcript and the admin). */
  async function transcript(chatId) {
    const { rows } = await db.query('select position, visitor_text, reply, created_at from agent_messages where chat_id = $1 order by position', [chatId])
    return rows
  }

  /** Deletes chats past their retention date; their messages and outbox rows go with them. */
  async function purgeExpired() {
    const { rows } = await db.query('delete from agent_chats where delete_after <= $1 returning id', [iso(now())])
    return rows.length
  }

  return { startChat, openChat, runTurn, transcript, purgeExpired }
}
