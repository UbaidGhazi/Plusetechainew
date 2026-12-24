import { z } from 'zod'
import { fieldErrors } from '@pulse/shared'
import { sendError } from '../errors.js'
import { KnowledgeError, deskavoKnowledgeItems } from '../agent/knowledge.js'
import { INSIGHT_DAYS, agentInsights, customAnswers } from '../agent/insights.js'

// Admin endpoints for Deskavo's own website agent (docs/agent.md, step 2). Admins only.
//
//   GET  /api/admin/agent/knowledge                   versions, and the passages of the draft and the live version
//   POST /api/admin/agent/knowledge/drafts            a new draft from the site's facts, plus extra approved answers
//   POST /api/admin/agent/knowledge/:version/publish  approve a draft: the agent uses it from now on
//   GET  /api/admin/agent/search?q=                   try a search against the live knowledge
//   GET  /api/admin/agent/insights?days=7|30          what the agent did: chats, answers, unanswered questions, requests, AI calls (step 7)
//   POST /api/admin/agent/requests/:id/retry          send a request that is waiting for review again (step 7)
//
// The agent belongs to one business (Deskavo's own, the same one that gets the site's
// inquiries; insights name it as businessId). Approving is logged in the activity log.

const adminOnly = { access: ['admin'] }

const draftBody = z.object({
  extra: z.array(z.object({
    question: z.string().trim().min(3).max(300),
    answer: z.string().trim().min(3).max(2000),
    url: z.string().regex(/^\/[A-Za-z0-9/_#?=&.-]*$/, 'Use a page on this site, starting with /').nullable().optional(),
  })).max(100).default([]),
}).strict()

const KNOWLEDGE_STATUS = { invalid: 422, refused: 422, not_found: 404, not_draft: 409 }

export default async function agentAdminRoutes(app, { knowledge, businessId, outbox = null, now = () => Date.now() }) {
  const fail = (reply, err) => {
    if (!(err instanceof KnowledgeError)) throw err
    return sendError(reply, KNOWLEDGE_STATUS[err.code] ?? 422, { message: err.message })
  }

  app.get('/api/admin/agent/knowledge', { config: adminOnly }, async () => {
    const versions = await knowledge.versions(businessId)
    const live = versions.find((v) => v.status === 'published') ?? null
    const draft = versions.find((v) => v.status === 'draft') ?? null
    const withItems = async (v) => {
      if (!v) return null
      const items = await knowledge.passages(businessId, v.version)
      return { ...v, items, answers: customAnswers(items) } // answers: the admin-added ones, to edit
    }
    return { businessId, versions, live: await withItems(live), draft: await withItems(draft) }
  })

  app.post('/api/admin/agent/knowledge/drafts', { config: adminOnly }, async (request, reply) => {
    const parsed = draftBody.safeParse(request.body ?? {})
    if (!parsed.success) return sendError(reply, 422, { fieldErrors: fieldErrors(parsed.error) })
    try {
      const made = await knowledge.draft({ businessId, items: deskavoKnowledgeItems(parsed.data.extra), actorId: request.user.id })
      return reply.code(201).send(made)
    } catch (err) {
      return fail(reply, err)
    }
  })

  app.post('/api/admin/agent/knowledge/:version/publish', { config: adminOnly }, async (request, reply) => {
    const version = Number(request.params.version)
    if (!Number.isInteger(version) || version < 1) return sendError(reply, 404)
    try {
      return await knowledge.publish({ businessId, version, actorId: request.user.id })
    } catch (err) {
      return fail(reply, err)
    }
  })

  app.get('/api/admin/agent/insights', { config: adminOnly }, async (request) => {
    const days = INSIGHT_DAYS.includes(Number(request.query.days)) ? Number(request.query.days) : 30
    const [insights, versions] = await Promise.all([
      app.db.together((q) => agentInsights(q, { businessId, days, now: now() })),
      knowledge.versions(businessId),
    ])
    // Name each passage the agent answered from, using the live version's titles.
    const live = versions.find((v) => v.status === 'published')
    const titles = new Map(live ? (await knowledge.passages(businessId, live.version)).map((p) => [p.source, p.title]) : [])
    return { ...insights, businessId, topics: insights.topics.map((t) => ({ ...t, title: titles.get(t.source) ?? t.source })) }
  })

  app.post('/api/admin/agent/requests/:id/retry', { config: adminOnly }, async (request, reply) => {
    if (!/^[0-9a-f-]{36}$/i.test(request.params.id)) return sendError(reply, 404)
    const { rows } = await app.db.query(
      `update agent_outbox set status = 'pending', attempts = 0, due_at = $3, last_error = null
        where id = $1 and business_id = $2 and status = 'review' returning id, kind`,
      [request.params.id, businessId, new Date(now()).toISOString()],
    )
    if (!rows[0]) return sendError(reply, 404)
    await app.db.query(
      `insert into activity_log (tenant_id, business_id, actor_id, action, entity_type, entity_id, details)
       select tenant_id, id, $2, 'agent.request_retried', 'agent_outbox', $3, $4 from businesses where id = $1`,
      [businessId, request.user.id, rows[0].id, JSON.stringify({ kind: rows[0].kind })],
    )
    outbox?.kick()
    return { id: rows[0].id, status: 'pending' }
  })

  app.get('/api/admin/agent/search', { config: adminOnly }, async (request, reply) => {
    const q = typeof request.query.q === 'string' ? request.query.q.trim().slice(0, 300) : ''
    if (!q) return sendError(reply, 422, { fieldErrors: { q: ['Type a question to search for.'] } })
    return { results: await knowledge.search({ businessId, query: q }) }
  })
}
