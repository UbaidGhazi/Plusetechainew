// What the website agent did, for the admin (docs/agent.md, step 7). One business, a window of days.
// Counts come from the saved chats (kept 30 days), the outbox and the daily AI counter. The
// unanswered questions are the visitors' own words: shown to admins only, and gone with the chats.

export const INSIGHT_DAYS = [7, 30]

export async function agentInsights(db, { businessId, days = 30, now = Date.now() }) {
  const since = new Date(now - days * 86_400_000).toISOString()
  const scope = [businessId, since]

  const [{ rows: [chats] }, { rows: kinds }, { rows: gaps }, { rows: topics }, { rows: requestRows }, { rows: review }, { rows: ai }] = await Promise.all([
    db.query(
      `select count(*)::int as total,
              count(*) filter (where exists (select 1 from agent_outbox o where o.chat_id = c.id))::int as with_request
         from agent_chats c where c.business_id = $1 and c.created_at >= $2`,
      scope,
    ),
    db.query(
      `select m.reply->>'kind' as kind, m.reply->>'by' as by, count(*)::int as n
         from agent_messages m join agent_chats c on c.id = m.chat_id
        where c.business_id = $1 and m.created_at >= $2
        group by 1, 2`,
      scope,
    ),
    db.query(
      `select lower(btrim(m.visitor_text)) as question, count(*)::int as count, max(m.created_at) as last_at
         from agent_messages m join agent_chats c on c.id = m.chat_id
        where c.business_id = $1 and m.created_at >= $2 and m.reply->>'kind' = 'handoff'
        group by 1 order by count desc, last_at desc limit 15`,
      scope,
    ),
    db.query(
      `select s.source, count(*)::int as count
         from agent_messages m join agent_chats c on c.id = m.chat_id,
              jsonb_array_elements_text(coalesce(m.reply->'sources', '[]'::jsonb)) as s(source)
        where c.business_id = $1 and m.created_at >= $2 and m.reply->>'kind' in ('answer', 'recommendation')
        group by 1 order by count desc limit 10`,
      scope,
    ),
    db.query(
      `select kind, status, count(*)::int as n from agent_outbox
        where business_id = $1 and created_at >= $2 group by 1, 2`,
      scope,
    ),
    // Requests that could not become leads: any age, until an admin retries them. No contact details.
    db.query(
      `select id, kind, attempts, last_error, created_at from agent_outbox
        where business_id = $1 and status = 'review' order by created_at`,
      [businessId],
    ),
    db.query(
      `select day::text as day, calls from agent_ai_usage
        where business_id = $1 and day >= ($2::timestamptz)::date order by day`,
      scope,
    ),
  ])

  const sum = (pred) => kinds.filter(pred).reduce((n, k) => n + k.n, 0)
  const replies = {
    total: sum(() => true),
    answered: sum((k) => k.kind === 'answer'),
    answeredByAi: sum((k) => k.kind === 'answer' && k.by === 'ai'),
    recommendations: sum((k) => k.kind === 'recommendation'),
    notAnswered: sum((k) => k.kind === 'handoff'),
    rules: sum((k) => k.by === 'rule' && k.kind !== 'handoff'),
    contact: sum((k) => k.by === 'contact'),
    advisorQuestions: sum((k) => k.kind === 'advisor_question'),
  }

  const requests = { demo: 0, appointment: 0, person: 0, delivered: 0, waiting: 0, review: 0 }
  for (const r of requestRows) {
    if (r.kind === 'demo_request') requests.demo += r.n
    if (r.kind === 'handoff') requests.person += r.n
    if (r.kind === 'appointment') requests.appointment += r.n
    if (r.status === 'delivered') requests.delivered += r.n
    if (r.status === 'pending') requests.waiting += r.n
    if (r.status === 'review') requests.review += r.n
  }

  return {
    days,
    chats: { total: chats.total, withRequest: chats.with_request },
    replies,
    gaps: gaps.map((g) => ({ question: g.question, count: g.count, lastAt: new Date(g.last_at).toISOString() })),
    topics,
    requests,
    review: review.map((r) => ({ id: r.id, kind: r.kind, attempts: r.attempts, error: r.last_error, createdAt: new Date(r.created_at).toISOString() })),
    aiCalls: { total: ai.reduce((n, d) => n + d.calls, 0), byDay: ai },
  }
}

/** The admin-added answers of a version (sources custom:N), put back together from their parts. */
export function customAnswers(items) {
  const bySource = new Map()
  for (const p of items) {
    if (!p.source.startsWith('custom:') || p.locale !== 'en') continue
    const a = bySource.get(p.source) ?? { question: p.title, parts: [], url: p.url ?? null }
    a.parts[p.part ?? 0] = p.body
    bySource.set(p.source, a)
  }
  return [...bySource.entries()]
    .sort(([a], [b]) => Number(a.split(':')[1]) - Number(b.split(':')[1]))
    .map(([, a]) => {
      const text = a.parts.filter(Boolean).join(' ')
      return { question: a.question, answer: text.startsWith(a.question) ? text.slice(a.question.length).trim() : text, url: a.url }
    })
}
