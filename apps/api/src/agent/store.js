// Saved chats for the website agent (migration 012). Everything about a chat lives in Postgres, so
// a chat survives an API restart and works the same on every server.
//
// A turn runs in three parts, so the AI call never holds a database lock (local PGlite runs one
// transaction at a time, so a lock held during a slow AI call would stall every other request):
//   1. read: the chat, its limits, and whether this message ID was already answered
//   2. think: the caller's turn function works out the reply and the next state (the graph)
//   3. write, in one statement: the message and reply, the new state, and any outbox work. The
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
  async function openChat(chatId, businessId, q = db) {
    const { rows } = await q.query(
      'select id, business_id, locale, state, turns, version, last_seen_at, delete_after from agent_chats where id = $1 and business_id = $2',
      [chatId, businessId],
    )
    const chat = rows[0]
    if (!chat) return null
    const t = now()
    if (new Date(chat.last_seen_at).getTime() + CHAT_IDLE_MS <= t || new Date(chat.delete_after).getTime() <= t) return null
    return chat
  }

  async function savedReply(chatId, messageId, q = db) {
    const { rows } = await q.query('select visitor_text, reply from agent_messages where chat_id = $1 and message_id = $2', [chatId, messageId])
    return rows[0] ?? null
  }

  const repeatOf = (saved, text) => (saved.visitor_text === text ? { status: 'repeat', reply: saved.reply } : { status: 'conflict' })

  /**
   * One visitor message. `turn(state, chat)` returns { reply, state, locale?, outbox?: [{ kind, payload }] }.
   * Returns { status: 'ok' | 'repeat', reply } or { status: 'gone' | 'conflict' | 'limit' | 'busy' }.
   */
  async function runTurn({ chatId, businessId, messageId, text, turn }) {
    // Two waits on the database per message, not eight: one read before thinking, one write after.
    const [chat, saved] = await db.together((q) => Promise.all([openChat(chatId, businessId, q), savedReply(chatId, messageId, q)]))
    if (!chat) return { status: 'gone' }
    if (saved) return repeatOf(saved, text)
    if (chat.turns >= CHAT_TURN_LIMIT) return { status: 'limit' }

    const result = await turn(chat.state, chat)

    // One statement, so all of it is saved or none. Nothing is written when the version moved on.
    const { rows } = await db.query(
      `with chat as (
         update agent_chats set state = $3, locale = $4, turns = turns + 1, version = version + 1, last_seen_at = $5
          where id = $1 and version = $2 returning id, business_id, turns
       ), message as (
         insert into agent_messages (chat_id, message_id, position, visitor_text, reply, created_at)
         select id, $6::uuid, turns, $7, $8::jsonb, $5 from chat
       ), work as (
         insert into agent_outbox (chat_id, business_id, kind, payload, created_at, due_at)
         select chat.id, chat.business_id, w->>'kind', w->'payload', $5, $5 from chat, jsonb_array_elements($9::jsonb) w
         on conflict (chat_id, kind) do nothing
       )
       select turns from chat`,
      [chatId, chat.version, JSON.stringify(result.state ?? {}), result.locale ?? chat.locale, iso(now()), messageId, text, JSON.stringify(result.reply), JSON.stringify(result.outbox ?? [])],
    )
    if (rows[0]) return { status: 'ok', reply: result.reply }
    // Another message was saved while this one was thinking; perhaps this same one, sent twice.
    const again = await savedReply(chatId, messageId)
    return again ? repeatOf(again, text) : { status: 'busy' }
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
