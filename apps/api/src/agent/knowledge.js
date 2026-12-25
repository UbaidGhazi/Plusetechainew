import { z } from 'zod'
import { siteKnowledgeItems } from '@pulse/shared'
import { customAnswers } from './insights.js'
import { words } from './models.js'

// What the website agent knows (migration 013, docs/agent.md step 2).
//
// draft    a new version of a business's knowledge: passages split, embedded and stored. Never searched.
// publish  an admin approves a draft: it becomes the one published version; the old one is retired.
// search   the published version only, filtered by business in SQL: vector search and word search,
//          merged by rank (reciprocal rank fusion), so a passage found by both comes first.
//
// Text that must never reach visitors is refused when a draft is made, not only when answering:
// the private founding offer and anything that looks like a secret.

const MAX_PART_CHARS = 900
const CANDIDATES = 20 // per search method, before merging
const RRF_K = 60
const TITLE_BONUS = 0.02 // when the question names a passage's title ("Website Lead Desk"), that passage leads

/** Text the agent must never know. Matches stay out of every draft. */
export const NEVER_IN_KNOWLEDGE = [
  ['the private founding offer', /C\$\s?50(?![0-9])|founding/i],
  // The site says staff sign in "with a 6-digit code as well as a password": only a value is refused.
  ['something that looks like a secret', /\b(api[_ -]?key|secret key|client secret|private key|bearer\s+\S)|\b(password|secret|token)\s*[:=]/i],
]

const STOP = new Set(
  'a an and are as at be by can do does for from has have how i in is it its me my of on or our so that the their them there this to us was we what when where which who why will with you your'.split(' '),
)

const itemSchema = z.object({
  source: z.string().min(1).max(100),
  kind: z.enum(['plan', 'about', 'faq', 'page', 'policy']),
  title: z.string().trim().min(1).max(200),
  text: z.string().trim().min(1).max(20_000),
  url: z.string().regex(/^\/[A-Za-z0-9/_#?=&.-]*$/).nullable().optional(),
  locale: z.enum(['en', 'fr']).default('en'),
})

/** Splits long text at sentence ends into parts of at most MAX_PART_CHARS. */
export function splitText(text, max = MAX_PART_CHARS) {
  const sentences = text.replace(/\s+/g, ' ').trim().match(/[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$/g) ?? [text]
  const parts = []
  let current = ''
  for (const s of sentences) {
    if (current && (current + s).length > max) {
      parts.push(current.trim())
      current = ''
    }
    current += s
  }
  if (current.trim()) parts.push(current.trim())
  return parts.flatMap((p) => (p.length <= max ? [p] : p.match(new RegExp(`.{1,${max}}`, 'g'))))
}

/** Deskavo's own knowledge for its website agent: the site's facts, plus approved extra answers. */
export function deskavoKnowledgeItems(extra = []) {
  return [
    ...siteKnowledgeItems(),
    ...extra.map((f, i) => ({ source: `custom:${i + 1}`, kind: 'faq', title: f.question, text: `${f.question} ${f.answer}`, url: f.url ?? null })),
  ]
}

// A price question also searches for the words every plan passage uses for its price, so plans
// come before general answers that only share the product's name.
// A question about going over a plan's allowance looks for the words the passages use for it.
const PRICE_QUESTION = /\b(price|prices|pricing|priced|cost|costs|how much|fee|fees|charge|charges|expensive|cheap|cheaper|cheapest|affordable|monthly rate)\b/i
const LIMIT_QUESTION = /\b(go over|run out|exceed\w*|over (my|the|our) (minutes|chats|limit|allowance)|reach (the|my|our) limit)\b/i
// Words a title shares with every price question; naming them does not name a plan.
const PRICE_WORDS = new Set(['price', 'pricing', 'cost', 'fee', 'plan', 'month'])
// Words many plan names share; they do not name one product.
const GENERIC_NAME = new Set(['ai', 'lead', 'desk', 'studio', 'assistant', 'unified'])
const MONEY_TITLE = new Set(['price', 'pricing', 'cost', 'fee'])
// Words that only ask ("tell me about", "how much"): they add nothing to what is asked about.
const ASK_WORDS = new Set(['much', 'tell', 'about', 'explain', 'describe', 'know', 'more', 'please', 'deskavo'])
const OVERVIEW_QUESTION = /\b(what (do|does|can) (you|deskavo|it) (offer|do|sell|provide)|what (is|are) (deskavo|you)|tell me (more )?about (deskavo|you|your (company|business|services|products))|your (services|products)|what you (do|offer))\b/i
export const expandQuery = (text) => `${text}${PRICE_QUESTION.test(text) ? ' price month' : ''}${LIMIT_QUESTION.test(text) ? ' limit allowance' : ''}`

/** The words of a search, as a Postgres word query that also matches longer forms ("plan" finds "plans"). */
function wordQuery(text) {
  const list = [...new Set(words(text).filter((w) => !STOP.has(w) && w.length > 1))].slice(0, 12)
  return list.length ? list.map((w) => `${w}:*`).join(' | ') : null
}

export class KnowledgeError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

export function createKnowledge({ db, embeddings }) {
  const vectorText = (v) => JSON.stringify(v)

  /** The published version of a business's knowledge, or null. */
  async function published(businessId) {
    const { rows } = await db.query(
      `select version, embedding_model as "embeddingModel", passages, approved_at as "approvedAt" from agent_knowledge_versions
       where business_id = $1 and status = 'published'`,
      [businessId],
    )
    return rows[0] ?? null
  }

  /** Every version, newest first. */
  async function versions(businessId) {
    const { rows } = await db.query(
      `select v.version, v.status, v.embedding_model as "embeddingModel", v.passages, v.created_at as "createdAt",
              v.approved_at as "approvedAt", u.name as "approvedBy"
         from agent_knowledge_versions v left join users u on u.id = v.approved_by
        where v.business_id = $1 order by v.version desc`,
      [businessId],
    )
    return rows
  }

  /** The passages of one version, in a stable order. */
  async function passages(businessId, version) {
    const { rows } = await db.query(
      `select source, kind, locale, title, body, url, part from agent_passages
       where business_id = $1 and version = $2 order by source, locale, part`,
      [businessId, version],
    )
    return rows
  }

  /**
   * Makes a new draft from items ({ source, kind, title, text, url?, locale? }). An older unpublished
   * draft is replaced. Throws KnowledgeError('invalid' | 'refused') with a readable message.
   */
  async function draft({ businessId, items, actorId = null }) {
    const parsed = z.array(itemSchema).min(1).max(500).safeParse(items)
    if (!parsed.success) throw new KnowledgeError('invalid', 'The knowledge items are not valid.')
    const sources = new Set()
    for (const item of parsed.data) {
      const key = `${item.source}|${item.locale}`
      if (sources.has(key)) throw new KnowledgeError('invalid', `"${item.source}" appears twice.`)
      sources.add(key)
      for (const [what, pattern] of NEVER_IN_KNOWLEDGE) {
        if (pattern.test(`${item.title} ${item.text}`)) throw new KnowledgeError('refused', `"${item.source}" contains ${what}, which the agent must never know.`)
      }
    }

    const rows = parsed.data.flatMap((item) =>
      splitText(item.text).map((body, i) => ({ ...item, body, part: i + 1 })),
    )
    // Embed before the transaction: an AI call must never hold the database.
    const vectors = await embeddings.embedDocuments(rows.map((r) => `${r.title}\n${r.body}`))

    return db.transaction(async (tx) => {
      await tx.query(`delete from agent_knowledge_versions where business_id = $1 and status = 'draft'`, [businessId])
      const { rows: [{ next }] } = await tx.query('select coalesce(max(version), 0) + 1 as next from agent_knowledge_versions where business_id = $1', [businessId])
      await tx.query(
        `insert into agent_knowledge_versions (business_id, version, status, embedding_model, passages, created_by) values ($1, $2, 'draft', $3, $4, $5)`,
        [businessId, next, embeddings.name, rows.length, actorId],
      )
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i]
        await tx.query(
          `insert into agent_passages (business_id, version, source, kind, locale, title, body, url, part, embedding)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [businessId, next, r.source, r.kind, r.locale, r.title, r.body, r.url ?? null, r.part, vectorText(vectors[i])],
        )
      }
      return { version: next, passages: rows.length }
    })
  }

  /** An admin approves a draft. Throws KnowledgeError('not_found' | 'not_draft'). */
  async function publish({ businessId, version, actorId = null }) {
    return db.transaction(async (tx) => {
      const { rows } = await tx.query(
        'select status from agent_knowledge_versions where business_id = $1 and version = $2 for update',
        [businessId, version],
      )
      if (!rows[0]) throw new KnowledgeError('not_found', 'That knowledge version does not exist.')
      if (rows[0].status !== 'draft') throw new KnowledgeError('not_draft', 'Only a draft can be approved.')
      await tx.query(`update agent_knowledge_versions set status = 'retired' where business_id = $1 and status = 'published'`, [businessId])
      await tx.query(
        `update agent_knowledge_versions set status = 'published', approved_by = $3, approved_at = now() where business_id = $1 and version = $2`,
        [businessId, version, actorId],
      )
      await tx.query(
        `insert into activity_log (tenant_id, business_id, actor_id, action, entity_type, details)
         select tenant_id, id, $2, 'agent.knowledge_published', 'business', $3 from businesses where id = $1`,
        [businessId, actorId, JSON.stringify({ version })],
      )
      return { version }
    })
  }

  /**
   * The best passages for a question, from the business's published knowledge only.
   * Each result: { source, kind, title, body, url, distance, wordMatch, score }, best first.
   * If the published passages were embedded with other embeddings (the AI switch changed), the
   * vector search is skipped and word search alone answers until the knowledge is re-approved.
   */
  async function search({ businessId, query, locale = 'en', limit = 5 }) {
    if (!String(query).trim()) return []
    // The question is embedded while the published version is looked up, then the three searches go
    // out together. If the embedding service is busy, the word searches answer alone.
    const [pub, vector] = await Promise.all([published(businessId), embeddings.embedQuery(expandQuery(query)).catch(() => null)])
    if (!pub) return []
    const scope = `business_id = $1 and version = $2 and locale in ($3, 'en')`
    const params = [businessId, pub.version, locale]
    const columns = 'id, source, kind, title, body, url'

    const none = { rows: [] }
    const tsq = wordQuery(expandQuery(query))
    const titleQuery = wordQuery(query)
    const [{ rows: byVector }, { rows: byWords }, { rows: byTitle }] = await db.together((q) => Promise.all([
      vector && pub.embeddingModel === embeddings.name
      ? q.query(
          `select ${columns}, embedding <=> $4 as distance from agent_passages where ${scope} order by embedding <=> $4 limit ${CANDIDATES}`,
          [...params, vectorText(vector)],
        )
      : none,
      tsq
      ? q.query(
          // Rank normalisation 2: divided by length, so a short passage about one thing beats a long list.
          `select ${columns}, ts_rank(words, to_tsquery('simple', $4), 2) as rank from agent_passages
           where ${scope} and words @@ to_tsquery('simple', $4) order by rank desc limit ${CANDIDATES}`,
          [...params, tsq],
        )
      : none,
      titleQuery
      ? q.query(
          `select ${columns} from agent_passages where ${scope} and to_tsvector('simple', title) @@ to_tsquery('simple', $4)
           order by ts_rank(to_tsvector('simple', title), to_tsquery('simple', $4), 2) desc, length(title) limit ${CANDIDATES}`,
          [...params, titleQuery],
        )
      : none,
    ]))

    const merged = new Map()
    const add = (rows, extra) =>
      rows.forEach((r, i) => {
        const m = merged.get(r.id) ?? { source: r.source, kind: r.kind, title: r.title, body: r.body, url: r.url, distance: null, wordMatch: false, score: 0 }
        m.score += 1 / (RRF_K + i + 1)
        Object.assign(m, extra(r))
        merged.set(r.id, m)
      })
    add(byVector, (r) => ({ distance: Number(r.distance) }))
    add(byWords, () => ({ wordMatch: true }))
    // A third list: passages whose title the question names ("WhatsApp Lead Desk price"), closest title
    // first. Without it, longer passages that repeat a plan's name can push the plan out of both lists.
    add(byTitle, () => ({ wordMatch: true }))
    // How much of each title the question names, in its own words (not the price expansion).
    const asked = new Set(words(query))
    let namesATitle = false
    for (const m of merged.values()) {
      const title = [...new Set(words(m.title).filter((w) => !STOP.has(w)))]
      // A product page passage ("AI Receptionist: Can it book appointments?") counts as named only
      // when the question names that product by its own word ("WhatsApp", "receptionist", not "AI" or
      // "lead desk"); otherwise the general answer leads.
      const product = m.source.startsWith('product:') ? words(m.title.split(':')[0]).filter((w) => !STOP.has(w) && !GENERIC_NAME.has(w)) : null
      const named = !title.length || (product && !product.some((w) => asked.has(w))) ? 0 : title.filter((w) => asked.has(w)).length / title.length
      m.score += TITLE_BONUS * named
      // Naming a whole name ("Website Lead Desk") beats naming part of another ("Unified Lead Desk"),
      // when the question is about that thing or its price. Not when it asks something more ("What does
      // the Website Lead Desk never do?"): then a passage about that leads. Not for FAQ titles either:
      // they are questions, and a short one ("Is there a setup fee?") is easy to name.
      const more = [...asked].filter((w) => !STOP.has(w) && !PRICE_WORDS.has(w) && !ASK_WORDS.has(w) && !title.includes(w))
      if (named === 1 && title.length > 1 && m.kind !== 'faq' && (PRICE_QUESTION.test(query) || !more.length)) m.score += TITLE_BONUS
      // Naming a thing, not just a price word: "Plans and prices" is not named by "price".
      const namesThing = title.some((w) => !PRICE_WORDS.has(w) && asked.has(w))
      if (namesThing && m.kind !== 'faq') namesATitle = true
      // A price question that names a plan, even in part ("the website chat"): that plan's price leads.
      if (namesThing && m.source.startsWith('plan:') && PRICE_QUESTION.test(query)) m.score += TITLE_BONUS
      // Answers about fees and prices lead only questions about money ("How long does setup take?").
      if (!PRICE_QUESTION.test(query) && title.some((w) => MONEY_TITLE.has(w))) m.score -= TITLE_BONUS / 2
      // "What do you offer?", "Tell me about Deskavo": the passages about Deskavo as a whole lead.
      if (OVERVIEW_QUESTION.test(query) && title.includes('deskavo')) m.score += TITLE_BONUS
    }
    // A general price question ("How much does it cost?") names no plan: the overview of all prices leads.
    if (PRICE_QUESTION.test(query) && !namesATitle) {
      for (const m of merged.values()) if (words(m.title).includes('price')) m.score += TITLE_BONUS
    }
    // A question about going over an allowance: the passage about limits leads.
    if (LIMIT_QUESTION.test(query)) {
      for (const m of merged.values()) if (m.kind === 'faq' && words(m.title).includes('limit')) m.score += TITLE_BONUS
    }
    return [...merged.values()].sort((a, b) => b.score - a.score).slice(0, limit)
  }

  return { published, versions, passages, draft, publish, search, embeddingsName: embeddings.name }
}

/**
 * Local development only: publish the site's own wording as the agent's knowledge, so the agent
 * works after `npm run dev` and follows the pages when their wording changes, or when the AI switch
 * changes how the search vectors are made. Answers an admin added are kept. Returns the new version, or null when the live one already matches.
 * Real deployments need an admin to approve a draft (POST /api/admin/agent/knowledge/...).
 */
export async function ensureLocalSiteKnowledge(knowledge, businessId) {
  const live = await knowledge.published(businessId)
  let items = deskavoKnowledgeItems()
  if (live) {
    const current = await knowledge.passages(businessId, live.version)
    items = deskavoKnowledgeItems(customAnswers(current))
    const want = items.flatMap((item) => splitText(item.text).map((body, i) => `${item.source}|${i + 1}|${item.title}|${item.url ?? ''}|${body}`)).sort()
    const have = current.map((p) => `${p.source}|${p.part}|${p.title}|${p.url ?? ''}|${p.body}`).sort()
    // Also when the search vectors were made another way (SITE_AGENT_AI changed): re-made with the new ones.
    const sameVectors = live.embeddingModel === knowledge.embeddingsName
    if (sameVectors && want.length === have.length && want.every((w, i) => w === have[i])) return null
  }
  const { version } = await knowledge.draft({ businessId, items })
  return knowledge.publish({ businessId, version })
}
