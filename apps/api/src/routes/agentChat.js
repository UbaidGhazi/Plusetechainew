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

const localeOf = (header = '') => (/^\s*fr\b/i.test(header) ? 'fr' : 'en')

export default async function agentChatRoutes(app, { agent, rateLimit }) {
  app.post('/api/agent/messages', { bodyLimit: 8 * 1024, config: { access: 'visitor', rateLimit } }, async (request, reply) => {
    const parsed = bodySchema.safeParse(request.body)
    if (!parsed.success) return sendError(reply, 422, { fieldErrors: fieldErrors(parsed.error) })
    const { messageId, text } = parsed.data

    let chatId = parsed.data.chatId ?? (await agent.startChat({ locale: localeOf(request.headers['accept-language']) }))
    let result = await agent.reply({ chatId, messageId, text })
    if (result.status === 'gone') {
      chatId = await agent.startChat({ locale: localeOf(request.headers['accept-language']) })
      result = await agent.reply({ chatId, messageId, text })
    }

    if (result.status === 'ok' || result.status === 'repeat') return { state: 'ok', chatId, reply: result.reply }
    if (result.status === 'limit') return { state: 'limit', chatId }
    return sendError(reply, 409, { message: result.status === 'busy' ? 'Please send your message again.' : 'That message was already sent with other text.' })
  })
}
