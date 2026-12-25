import { z } from 'zod'
import { fieldErrors } from '@pulse/shared'
import { sendError } from '../errors.js'

// POST /api/agent/messages: Deskavo's website agent on Deskavo's own public pages (docs/agent.md,
// step 6). Public, rate limited per IP, same-site only (the usual Origin check). The business is the
// server's (the one that gets the site's inquiries), never taken from the browser.
//
// Body: { chatId?, messageId, text }. Without chatId, or when the chat has ended (idle, deleted), a
// new chat starts and its id comes back: the browser sends it with the next message. The same
// messageId again returns the saved reply. Messages are never logged.
//
// 200 { state: 'ok', chatId, reply }        reply: { kind, text, action, link, sources, by }
// 200 { state: 'limit', chatId }            the chat reached its message limit
// 409 conflict / busy                       same message ID with other text, or two at once

const bodySchema = z.strictObject({
  chatId: z.uuid().optional(),
  messageId: z.uuid('Send a message ID.'),
  text: z.string().trim().min(1, 'Type a message.').max(1000, 'Keep it under 1,000 characters.'),
})

const MAX_BASE64 = 7 * 1024 * 1024 // a 5 MB file
const HEAVY_PER_WINDOW = 10 // files and voice messages, per visitor in the usual time window
const base64 = z.string().min(1).max(MAX_BASE64).regex(/^[A-Za-z0-9+/]+={0,2}$/, 'The file did not arrive whole.')
const fileSchema = bodySchema.omit({ text: true }).extend({
  name: z.string().trim().min(1).max(120),
  mime: z.enum(['image/png', 'image/jpeg', 'image/webp', 'application/pdf', 'text/plain'], 'Attach a picture, a PDF or a text file.'),
  data: base64,
})
const voiceSchema = z.strictObject({ mime: z.string().max(80).regex(/^audio\/(webm|ogg|mp4|mpeg|wav)\b/), data: base64 })

const localeOf = (header = '') => (/^\s*fr\b/i.test(header) ? 'fr' : 'en')

export default async function agentChatRoutes(app, { agent, rateLimit }) {
  const body = (maxBytes) => ({ bodyLimit: maxBytes, config: { access: 'visitor', rateLimit } })
  const heavy = (maxBytes) => ({ bodyLimit: maxBytes, config: { access: 'visitor', rateLimit: { ...rateLimit, max: Math.min(rateLimit?.max ?? HEAVY_PER_WINDOW, HEAVY_PER_WINDOW) } } })

  app.post('/api/agent/messages', body(8 * 1024), async (request, reply) => {
    const parsed = bodySchema.safeParse(request.body)
    if (!parsed.success) return sendError(reply, 422, { fieldErrors: fieldErrors(parsed.error) })
    return answer(request, reply, parsed.data)
  })

  // A picture, PDF or text file: read once by the AI, never saved.
  app.post('/api/agent/files', heavy(MAX_BASE64 + 4 * 1024), async (request, reply) => {
    const parsed = fileSchema.safeParse(request.body)
    if (!parsed.success) return sendError(reply, 422, { fieldErrors: fieldErrors(parsed.error) })
    const { name, mime, data, ...rest } = parsed.data
    return answer(request, reply, { ...rest, text: `Attached a file: ${name}`, file: { name, mime, data } })
  })

  // A spoken question: 200 { text, language }. The browser then sends the words as a message.
  app.post('/api/agent/voice', heavy(MAX_BASE64), async (request, reply) => {
    const parsed = voiceSchema.safeParse(request.body)
    if (!parsed.success) return sendError(reply, 422, { fieldErrors: fieldErrors(parsed.error) })
    const heard = await agent.hear(parsed.data)
    if (!heard) return reply.code(503).send({ error: { code: 'voice_unavailable', message: 'Voice is not available right now. Please type your question.' } })
    return { text: heard.text.slice(0, 1000), language: heard.language }
  })

  async function answer(request, reply, { messageId, text, file, ...given }) {
    let chatId = given.chatId ?? (await agent.startChat({ locale: localeOf(request.headers['accept-language']) }))
    let result = await agent.reply({ chatId, messageId, text, file })
    if (result.status === 'gone') {
      chatId = await agent.startChat({ locale: localeOf(request.headers['accept-language']) })
      result = await agent.reply({ chatId, messageId, text, file })
    }

    if (result.status === 'ok' || result.status === 'repeat') return { state: 'ok', chatId, reply: result.reply }
    if (result.status === 'limit') return { state: 'limit', chatId }
    return sendError(reply, 409, { message: result.status === 'busy' ? 'Please send your message again.' : 'That message was already sent with other text.' })
  }
}
