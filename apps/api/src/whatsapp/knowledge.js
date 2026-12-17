// The WhatsApp agent's knowledge (plan Section 12, step 4): a business's live approved FAQs (the
// highest faq_sets version), searched by meaning. At most 25 FAQs per business, so the vectors are
// kept in memory per FAQ set version and rebuilt when a new version is approved.
//
// With Gemini embeddings (WHATSAPP_AGENT_AI=gemini) a French question finds the English FAQ that
// answers it. The local embeddings (no AI service) match shared words only, so they work within
// one language; that mode exists for tests and for running with AI off.

const cosine = (a, b) => {
  let dot = 0
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i]
  return dot // both vectors have length 1
}
const unit = (v) => {
  const length = Math.hypot(...v) || 1
  return v.map((x) => x / length)
}

/** How sure a match must be to answer from it, per embeddings kind. */
export const MATCH_THRESHOLD = { local: 0.5, gemini: 0.62 }

// Local embeddings match shared words, so the small words every question has ("are you", "est-ce
// que") would make unrelated questions look alike. They are dropped before a local search.
const STOP = new Set(`a an and are as at be but by can could do does for from have how i if in is it me my of on or our please
so that the their there they this to us we what when where which who why will with would you your hi hello thanks
au aux avec ce ces dans de des du elle en est et il je la le les leur ma mais me mes mon ne nous on ou par pas pour qu
que qui sa se ses son sur ta te tes ton tu un une vos votre vous bonjour merci est-ce`.split(/\s+/))
export const keywords = (text) =>
  String(text)
    .toLowerCase()
    .split(/[^\p{L}\p{N}'-]+/u)
    .filter((w) => w && !STOP.has(w))
    .join(' ')

/** An FAQ without its vector. */
const plain = (f) => ({ id: f.id, ref: f.ref, question: f.question, answer: f.answer })

export function createWaKnowledge({ embeddings }) {
  const cache = new Map() // faq_set id -> [{ id, ref, question, answer, vector }]
  const threshold = MATCH_THRESHOLD[embeddings.name] ?? 0.6
  const prep = embeddings.name === 'local' ? keywords : (t) => t

  async function liveFaqs(q, businessId) {
    const { rows } = await q.query(
      `select f.id, f.position, f.question, f.answer, s.id as set_id
         from faq_sets s join faqs f on f.faq_set_id = s.id
        where s.business_id = $1
          and s.version = (select max(version) from faq_sets where business_id = $1)
        order by f.position`,
      [businessId],
    )
    if (!rows.length) return []
    const setId = rows[0].set_id
    if (!cache.has(setId)) {
      // Local search compares with the question only: answers share words ("call you back") with other questions.
      const vectors = await embeddings.embedDocuments(rows.map((r) => (embeddings.name === 'local' ? keywords(r.question) : `${r.question}\n${r.answer}`)))
      cache.set(setId, rows.map((r, i) => ({ id: r.id, ref: `F${r.position}`, question: r.question, answer: r.answer, vector: unit(vectors[i]) })))
    }
    return cache.get(setId)
  }

  return {
    threshold,
    /** Every live FAQ, without vectors. */
    async faqs(q, businessId) {
      return (await liveFaqs(q, businessId)).map(plain)
    },
    /** The best matches for a question, best first, with a score and whether it is a confident match. */
    async search(q, businessId, text, { k = 4 } = {}) {
      const faqs = await liveFaqs(q, businessId)
      if (!faqs.length || !text?.trim()) return []
      const v = unit(await embeddings.embedQuery(prep(text)))
      return faqs
        .map((f) => ({ ...plain(f), score: cosine(v, f.vector) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, k)
        .map((f) => ({ ...f, confident: f.score >= threshold }))
    },
  }
}
