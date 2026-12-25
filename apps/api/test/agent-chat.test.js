import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createDb, migrate, seed, IDS } from '@pulse/db'
import { buildApp } from '../src/app.js'
import { ensureLocalSiteKnowledge } from '../src/agent/knowledge.js'
import { LocalEmbeddings, createFakeChatModel } from '../src/agent/models.js'
import { createFakeTranscriber } from '../src/whatsapp/transcribe.js'

// Website agent, step 6: POST /api/agent/messages, the chat on Deskavo's public pages.

const PULSE = IDS.businesses.pulse
let db
let app

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  app = buildApp({ db, inquiryBusinessId: PULSE, autoDeliver: false, agentRateLimit: { max: 1000, timeWindow: '1 minute' } })
  await app.ready()
  await ensureLocalSiteKnowledge(app.agentKnowledge, PULSE)
}, 60_000)
afterAll(async () => {
  await app?.close()
  await db?.close()
})

const post = (payload, headers = {}) => app.inject({ method: 'POST', url: '/api/agent/messages', payload, headers })
const say = async (text, chatId) => {
  const res = await post({ ...(chatId ? { chatId } : {}), messageId: crypto.randomUUID(), text })
  expect(res.statusCode).toBe(200)
  return res.json()
}

describe('POST /api/agent/messages', () => {
  it('counts usage: one chat session per chat and one reply per answer, a repeated message once', async () => {
    const usage = async (chatId) => (await db.query(
      `select kind, sum(quantity)::int as n from usage_events where session_id = $1 group by kind order by kind`, [chatId],
    )).rows
    const first = await say('hi')
    const messageId = crypto.randomUUID()
    await post({ chatId: first.chatId, messageId, text: 'What is Deskavo?' })
    await post({ chatId: first.chatId, messageId, text: 'What is Deskavo?' }) // the browser sends it again
    expect(await usage(first.chatId)).toEqual([{ kind: 'ai_reply', n: 2 }, { kind: 'chat_session', n: 1 }])
    const { rows } = await db.query(`select distinct business_id, channel_kind from usage_events where session_id = $1`, [first.chatId])
    expect(rows).toEqual([{ business_id: PULSE, channel_kind: 'web_chat' }])
  })

  it('starts a chat, answers from approved knowledge, and continues the same chat', async () => {
    const first = await say('How much is the AI receptionist?')
    expect(first).toMatchObject({ state: 'ok', chatId: expect.any(String), reply: { kind: 'answer', action: 'pricing', sources: ['plan:ai_receptionist'] } })
    const next = await say('and the setup fee?', first.chatId)
    expect(next.chatId).toBe(first.chatId)
    expect(next.reply.sources).toEqual(['plan:ai_receptionist'])
    const { rows } = await db.query('select business_id, turns from agent_chats where id = $1', [first.chatId])
    expect(rows[0]).toEqual({ business_id: PULSE, turns: 2 })
  })

  it('the business is the server’s: a business id from the browser is refused', async () => {
    const res = await post({ messageId: crypto.randomUUID(), text: 'hi', businessId: IDS.businesses.harbourA })
    expect(res.statusCode).toBe(422)
  })

  it('a demo request in the chat becomes a lead for Deskavo’s sales business', async () => {
    let chatId
    for (const text of ['I want to book a demo', 'Sam Lee', 'sam@example.ca', 'Lee Plumbing', 'yes']) chatId = (await say(text, chatId)).chatId
    await app.agentOutbox.deliverPending()
    const { rows } = await db.query(`select l.business_id, l.channel from agent_outbox o join leads l on l.id = o.lead_id where o.chat_id = $1`, [chatId])
    expect(rows).toEqual([{ business_id: PULSE, channel: 'chat' }])
  })

  it('the same message id returns the saved reply', async () => {
    const messageId = crypto.randomUUID()
    const a = (await post({ messageId, text: 'Is my customer data safe?' })).json()
    const b = (await post({ chatId: a.chatId, messageId, text: 'Is my customer data safe?' })).json()
    expect(b).toEqual(a)
    const other = await post({ chatId: a.chatId, messageId, text: 'Something else' })
    expect(other.statusCode).toBe(409)
  })

  it('an unknown or deleted chat starts a new one', async () => {
    const r = await say('Hello', crypto.randomUUID())
    expect(r.state).toBe('ok')
    expect((await db.query('select 1 from agent_chats where id = $1', [r.chatId])).rows).toHaveLength(1)
  })

  it('French from the browser’s language', async () => {
    const res = await post({ messageId: crypto.randomUUID(), text: 'Bonjour' }, { 'accept-language': 'fr-CA,fr;q=0.9' })
    expect(res.json().reply.text).toMatch(/^Bonjour !/)
  })

  it('checks the input: empty, too long, no message id', async () => {
    expect((await post({ messageId: crypto.randomUUID(), text: '  ' })).statusCode).toBe(422)
    expect((await post({ messageId: crypto.randomUUID(), text: 'x'.repeat(1001) })).statusCode).toBe(422)
    expect((await post({ text: 'hi' })).statusCode).toBe(422)
  })

  it('refuses other sites', async () => {
    const res = await post({ messageId: crypto.randomUUID(), text: 'hi' }, { origin: 'https://evil.example' })
    expect(res.statusCode).toBe(403)
  })

  it('is rate limited per visitor', async () => {
    const limited = buildApp({ db, inquiryBusinessId: PULSE, autoDeliver: false, agentRateLimit: { max: 2, timeWindow: '1 minute' } })
    await limited.ready()
    const codes = []
    for (let i = 0; i < 3; i++) codes.push((await limited.inject({ method: 'POST', url: '/api/agent/messages', payload: { messageId: crypto.randomUUID(), text: 'hi' } })).statusCode)
    expect(codes).toEqual([200, 200, 429])
    await limited.close()
  })
})

describe('voice and files', () => {
  const b64 = (s) => Buffer.from(s).toString('base64')
  const PDF = { name: 'menu.pdf', mime: 'application/pdf', data: b64('a menu') }
  const withAi = async (respond, fn) => {
    const chat = createFakeChatModel(respond)
    const ai = buildApp({ db, inquiryBusinessId: PULSE, autoDeliver: false, agentModels: { chat, embeddings: new LocalEmbeddings() }, whatsappTranscriber: createFakeTranscriber() })
    try {
      await fn((url, payload) => ai.inject({ method: 'POST', url, payload }), chat)
    } finally {
      await ai.close()
    }
  }

  it('writes down a spoken question; says so when it cannot', async () => {
    await withAi(() => ({}), async (send) => {
      const res = await send('/api/agent/voice', { mime: 'audio/webm;codecs=opus', data: b64('What does it cost?') })
      expect(res.json()).toEqual({ text: 'What does it cost?', language: 'en' })
      expect((await send('/api/agent/voice', { mime: 'video/mp4', data: b64('x') })).statusCode).toBe(422)
    })
    const off = await app.inject({ method: 'POST', url: '/api/agent/voice', payload: { mime: 'audio/webm', data: b64('hi') } })
    expect(off.statusCode).toBe(503)
  })

  it('reads a file, talks about that business, and never saves the file', async () => {
    await withAi((req) => (req.file ? { readable: true, summary: 'A restaurant menu with 12 dishes. Card 4111 1111 1111 1111.' } : { kind: 'answer', answer: 'Your menu with 12 dishes looks great. Are you looking for more reservations?', sources: ['training:restaurants'] }), async (send, chat) => {
      const res = (await send('/api/agent/files', { messageId: crypto.randomUUID(), ...PDF })).json()
      expect(res.reply).toMatchObject({ kind: 'answer', by: 'ai', sources: ['training:restaurants'] })
      expect(chat.calls[0].file).toEqual({ mime: PDF.mime, data: PDF.data })
      expect(chat.calls[1].input).toMatchObject({ attached: true, business: { kind: 'restaurants' } })
      expect(chat.calls[1].input.question).not.toContain('4111')
      const { rows } = await db.query('select c.state::text as state, m.visitor_text from agent_chats c join agent_messages m on m.chat_id = c.id where c.id = $1', [res.chatId])
      expect(rows[0].visitor_text).toBe('Attached a file: menu.pdf')
      expect(rows[0].state).not.toContain(PDF.data)
    })
  })

  it('an unreadable file, no AI, or a wrong kind of file gets a plain answer', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/agent/files', payload: { messageId: crypto.randomUUID(), ...PDF } })
    expect(res.json().reply).toMatchObject({ kind: 'file', text: expect.stringMatching(/^I couldn’t read that file/) })
    expect((await app.inject({ method: 'POST', url: '/api/agent/files', payload: { messageId: crypto.randomUUID(), ...PDF, mime: 'application/zip' } })).statusCode).toBe(422)
  })

  it('a file sent while giving details does not lose the request', async () => {
    const first = await say('book a demo')
    const res = await app.inject({ method: 'POST', url: '/api/agent/files', payload: { chatId: first.chatId, messageId: crypto.randomUUID(), ...PDF } })
    expect(res.json().reply.text).toMatch(/finish your request first/)
    expect((await say('Sam', first.chatId)).reply.text).toMatch(/^Thanks, Sam\./)
  })
})
