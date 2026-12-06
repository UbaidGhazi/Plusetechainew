import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import {
  CHAT_REPLIES_PER_SESSION,
  USAGE_WARN_RATIO,
  chatGreeting,
  chatRequestSchema,
  fieldErrors,
  widgetConfigQuerySchema,
} from '@pulse/shared'
import { sendError } from '../errors.js'
import { usageRows } from '../usage.js'

// Chat widget (plan Section 8, spec 10).
//
// Domain check: the chat panel is an iframe page served from here. Its Content-Security-Policy
// lists the channel's allowed domains in frame-ancestors, so browsers refuse to show it on any
// other site, and a Referer from another site gets 404. The iframe then calls the API from
// Pulse's own origin, so the usual Origin and CSRF rules apply to chat requests.
//
// Counting: sessions and AI replies are counted here, never in the browser. A new session counts
// one chat session against the monthly cap; each AI reply counts against the 10 per session.

export const DEFAULT_WIDGET_DIR = fileURLToPath(new URL('../../../widget/dist/', import.meta.url))
const ASSET_NAME = /^[\w.-]+\.(js|css|woff2?|svg|png)$/
const TYPES = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', woff: 'font/woff', woff2: 'font/woff2', svg: 'image/svg+xml', png: 'image/png' }

const FALLBACK = (repliesLeft = 0) => ({ reply: null, repliesLeft, state: 'fallback' })
const HANDOFF = (repliesLeft) => ({ reply: null, repliesLeft, state: 'handoff' })

/** CSP host sources for the allowed domains: any port, and subdomains of real domains. */
export function frameAncestors(domains) {
  const sources = domains.flatMap((d) => (d === 'localhost' || /^[\d.]+$/.test(d) ? [`${d}:*`] : [`https://${d}`, `https://*.${d}`]))
  return sources.length ? sources.join(' ') : "'none'"
}

const hostAllowed = (host, domains) => domains.some((d) => host === d || host.endsWith(`.${d}`))

export default async function widgetRoutes(app, { provider, rateLimit, widgetDir = DEFAULT_WIDGET_DIR, now = () => Date.now() }) {
  const { db } = app

  /** The web chat channel for a site key, with its business and tenant, or null. */
  async function channelFor(q, siteKey, { lock = false } = {}) {
    const { rows } = await q.query(
      `select c.id, c.state, c.monthly_limit, c.allowed_domains, b.id as business_id, b.name as business_name,
              b.tenant_id, t.status as tenant_status, t.allowances
         from channels c join businesses b on b.id = c.business_id join tenants t on t.id = b.tenant_id
        where c.kind = 'web_chat' and c.site_key = $1 ${lock ? 'for update of c' : ''}`,
      [siteKey],
    )
    return rows[0] ?? null
  }

  const live = (channel) => channel.state === 'on' && channel.tenant_status === 'active'

  const sendFile = async (reply, file, type, cache) => {
    try {
      const body = await readFile(path.join(widgetDir, file))
      return reply.header('Content-Type', type).header('Cache-Control', cache).send(body)
    } catch {
      return sendError(reply, 404) // widget not built
    }
  }

  // ---------- files ----------

  // Loader script for client sites: <script src=".../widget.js" data-site-key="..." async></script>
  app.get('/widget.js', { config: { access: 'visitor' } }, (request, reply) =>
    sendFile(reply.header('Access-Control-Allow-Origin', '*'), 'widget.js', TYPES.js, 'public, max-age=300'),
  )

  app.get('/widget/assets/:file', { config: { access: 'visitor' } }, (request, reply) => {
    const { file } = request.params
    if (!ASSET_NAME.test(file)) return sendError(reply, 404)
    return sendFile(reply, path.join('assets', file), TYPES[file.split('.').pop()], 'public, max-age=31536000, immutable')
  })

  app.get('/widget/frame', { config: { access: 'visitor' } }, async (request, reply) => {
    const parsed = widgetConfigQuerySchema.safeParse(request.query ?? {})
    const channel = parsed.success ? await channelFor(db, parsed.data.siteKey) : null
    if (!channel) return sendError(reply, 404)
    const referer = request.headers.referer
    if (referer) {
      let host = null
      try {
        host = new URL(referer).hostname
      } catch {
        // unreadable Referer: treat as another site
      }
      const ownHost = (request.headers['x-forwarded-host'] ?? request.headers.host ?? '').split(':')[0]
      if (host !== ownHost && !hostAllowed(host ?? '', channel.allowed_domains)) return sendError(reply, 404)
    }
    reply
      .header(
        'Content-Security-Policy',
        [
          `frame-ancestors ${frameAncestors(channel.allowed_domains)}`,
          "default-src 'self'",
          "script-src 'self'",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data:",
          "connect-src 'self'",
          "base-uri 'none'",
          "form-action 'none'",
          "object-src 'none'",
        ].join('; '),
      )
      .header('X-Robots-Tag', 'noindex')
      .header('Referrer-Policy', 'no-referrer')
    return sendFile(reply, 'frame.html', 'text/html; charset=utf-8', 'no-store')
  })

  // ---------- API ----------

  app.get('/api/widget/config', { config: { access: 'visitor' } }, async (request, reply) => {
    const parsed = widgetConfigQuerySchema.safeParse(request.query ?? {})
    if (!parsed.success) return sendError(reply, 404)
    const channel = await channelFor(db, parsed.data.siteKey)
    if (!channel) return sendError(reply, 404)
    return {
      businessName: channel.business_name,
      greeting: chatGreeting(channel.business_name),
      state: live(channel) ? 'on' : channel.state === 'on' ? 'fallback' : channel.state,
    }
  })

  /** Writes an activity entry once per business, action and billing cycle. */
  async function logOncePerCycle(q, channel, action, level, details) {
    const seen = await q.query(
      `select 1 from activity_log where business_id = $1 and action = $2 and details->>'cycleStart' = $3 limit 1`,
      [channel.business_id, action, details.cycleStart],
    )
    if (seen.rows.length) return
    await q.query(
      `insert into activity_log (tenant_id, business_id, action, entity_type, entity_id, level, details)
       values ($1, $2, $3, 'channel', $4, $5, $6)`,
      [channel.tenant_id, channel.business_id, action, channel.id, level, JSON.stringify(details)],
    )
  }

  const logFailure = (channel) =>
    db.query(
      `insert into activity_log (tenant_id, business_id, action, entity_type, entity_id, level, details)
       values ($1, $2, 'chat.fallback', 'channel', $3, 'warning', $4)`,
      [channel.tenant_id, channel.business_id, channel.id, JSON.stringify({ reason: 'service_failure', provider: provider.name })],
    )

  app.post('/api/chat', { config: { access: 'visitor', rateLimit } }, async (request, reply) => {
    const parsed = chatRequestSchema.safeParse(request.body ?? {})
    if (!parsed.success) return sendError(reply, 422, { fieldErrors: fieldErrors(parsed.error) })
    const { siteKey, sessionId, message } = parsed.data

    // Step 1: open or find the session, and stop here when the visitor must get the form.
    const start = await db.transaction(async (tx) => {
      // Locking the channel row makes concurrent new sessions queue for the cap check.
      const channel = await channelFor(tx, siteKey, { lock: true })
      if (!channel) return { status: 404 }
      if (!live(channel)) return { status: 200, body: FALLBACK() }

      const found = await tx.query('select replies from chat_sessions where channel_id = $1 and id = $2', [channel.id, sessionId])
      if (found.rows[0]) return { status: 200, channel, replies: found.rows[0].replies }

      const [usage] = await usageRows(tx, { businessIds: [channel.business_id], now: new Date(now()) })
      const limit = channel.monthly_limit ?? channel.allowances?.chatSessions ?? null
      const cycle = { cycleStart: usage.cycleStart, cycleEnd: usage.cycleEnd }
      if (limit != null && usage.chatSessionsUsed >= limit) {
        await logOncePerCycle(tx, channel, 'usage.cap_reached', 'warning', { kind: 'chat_session', used: usage.chatSessionsUsed, limit, ...cycle })
        return { status: 200, body: FALLBACK() }
      }
      await tx.query('insert into chat_sessions (id, channel_id, business_id) values ($1, $2, $3)', [sessionId, channel.id, channel.business_id])
      await tx.query(
        `insert into usage_events (business_id, channel_kind, kind, quantity, occurred_at, provider_event_id, session_id)
         values ($1, 'web_chat', 'chat_session', 1, $2, $3, $4)`,
        [channel.business_id, new Date(now()).toISOString(), `chat:${channel.id}:${sessionId}`, sessionId],
      )
      const used = usage.chatSessionsUsed + 1
      if (limit != null && limit > 0 && used >= limit * USAGE_WARN_RATIO) {
        await logOncePerCycle(tx, channel, 'usage.warning', 'warning', { kind: 'chat_session', used, limit, ...cycle })
      }
      return { status: 200, channel, replies: 0 }
    })
    if (start.status === 404) return sendError(reply, 404)
    if (start.body) return start.body
    const { channel } = start
    if (start.replies >= CHAT_REPLIES_PER_SESSION) return HANDOFF(0)

    // Step 2: answer only from the live approved FAQs (outside the transaction: a provider may be slow).
    const { rows: faqs } = await db.query(
      `select f.question, f.answer from faqs f
        where f.faq_set_id = (select id from faq_sets where business_id = $1 order by version desc limit 1)
        order by f.position`,
      [channel.business_id],
    )
    let answer
    try {
      answer = await provider.answer({ message, faqs })
    } catch (err) {
      request.log.warn({ err }, 'chat provider failed')
      await logFailure(channel)
      return FALLBACK()
    }
    const left = CHAT_REPLIES_PER_SESSION - start.replies
    if (!answer) return HANDOFF(left)

    // Step 3: count the reply; the condition keeps parallel messages from passing 10.
    const counted = await db.transaction(async (tx) => {
      const { rows } = await tx.query(
        `update chat_sessions set replies = replies + 1 where channel_id = $1 and id = $2 and replies < $3 returning replies`,
        [channel.id, sessionId, CHAT_REPLIES_PER_SESSION],
      )
      if (!rows[0]) return null
      await tx.query(
        `insert into usage_events (business_id, channel_kind, kind, quantity, occurred_at, session_id)
         values ($1, 'web_chat', 'ai_reply', 1, $2, $3)`,
        [channel.business_id, new Date(now()).toISOString(), sessionId],
      )
      return rows[0].replies
    })
    if (counted == null) return HANDOFF(0)
    return { reply: answer, repliesLeft: CHAT_REPLIES_PER_SESSION - counted, state: 'ok' }
  })
}
