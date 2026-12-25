import { Embeddings } from '@langchain/core/embeddings'
import { z } from 'zod'

// The website agent's AI parts, behind one switch (agentModelsFromEnv):
//
//   chat model   generate({ system, input, schema }) -> an object that matches the zod schema.
//                The visitor's text only ever goes in `input`, as data; instructions stay in
//                `system`. Throwing means the service failed: the agent then answers without AI.
//   embeddings   LangChain Embeddings: embedQuery(text) and embedDocuments(texts) -> vectors of
//                EMBEDDING_DIMENSIONS numbers, for the knowledge search.
//
// Real Gemini calls need approval (approvals #3 and #4 in docs/handoff), so they are used only when
// SITE_AGENT_AI=gemini is set together with GEMINI_API_KEY. Otherwise the agent runs on the local
// embeddings below and no chat model: no key, no cost, nothing leaves the server.

export const EMBEDDING_DIMENSIONS = 768

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models/'

// Words ending in "s" that are not plurals.
const NOT_PLURAL = new Set(['does', 'this', 'yes', 'plus', 'always', 'was', 'has', 'its', 'his', 'is', 'us', 'thus', 'status', 'bonus', 'focus', 'basis', 'analysis', 'canvas', 'perhaps', 'whereas', 'across', 'unless'])

/** Words for the local embeddings: lower case, accents removed, a plural "s" dropped. */
export function words(text) {
  return String(text)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .match(/[a-z0-9]+/g)
    ?.map((w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') && !NOT_PLURAL.has(w) ? w.slice(0, -1) : w)) ?? []
}

/** FNV-1a: a small, stable string hash. */
function hash(text) {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h
}

/**
 * Local embeddings: each word (and each pair of neighbouring words) lights up one of 768 slots,
 * then the vector is scaled to length 1. Texts that share words come out close together. Good
 * enough to search a business's own approved answers with no AI service; real embeddings also
 * match different words with the same meaning.
 */
export class LocalEmbeddings extends Embeddings {
  name = 'local'

  constructor() {
    super({})
  }

  async embedQuery(text) {
    const v = new Array(EMBEDDING_DIMENSIONS).fill(0)
    const list = words(text)
    for (const w of list) v[hash(w) % EMBEDDING_DIMENSIONS] += 1
    for (let i = 1; i < list.length; i++) v[hash(`${list[i - 1]} ${list[i]}`) % EMBEDDING_DIMENSIONS] += 0.5
    const length = Math.hypot(...v) || 1
    return v.map((x) => x / length)
  }

  async embedDocuments(texts) {
    return Promise.all(texts.map((t) => this.embedQuery(t)))
  }
}

/** Gemini embeddings through the REST API. The key goes in a header, never in the URL. */
export class GeminiEmbeddings extends Embeddings {
  constructor({ apiKey, model = 'gemini-embedding-001', fetchImpl = fetch, timeoutMs = 10_000 }) {
    super({})
    this.name = 'gemini'
    this.model = model
    this.apiKey = apiKey
    this.fetchImpl = fetchImpl
    this.timeoutMs = timeoutMs
  }

  async #embed(texts, taskType) {
    const res = await this.fetchImpl(`${GEMINI}${encodeURIComponent(this.model)}:batchEmbedContents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey },
      signal: AbortSignal.timeout(this.timeoutMs),
      body: JSON.stringify({
        requests: texts.map((text) => ({
          model: `models/${this.model}`,
          content: { parts: [{ text }] },
          taskType,
          outputDimensionality: EMBEDDING_DIMENSIONS,
        })),
      }),
    })
    if (!res.ok) throw Object.assign(new Error(`gemini embeddings ${res.status}`), { status: res.status })
    const body = await res.json()
    const vectors = body.embeddings?.map((e) => e.values)
    if (vectors?.length !== texts.length || vectors.some((v) => v?.length !== EMBEDDING_DIMENSIONS)) throw new Error('gemini embeddings: unexpected answer')
    return vectors
  }

  async embedQuery(text) {
    return (await this.#embed([text], 'RETRIEVAL_QUERY'))[0]
  }

  async embedDocuments(texts) {
    const out = []
    for (let i = 0; i < texts.length; i += 100) out.push(...(await this.#embed(texts.slice(i, i + 100), 'RETRIEVAL_DOCUMENT')))
    return out
  }
}

/** For tests: a chat model that answers with `respond(request)`, recording every request. */
export function createFakeChatModel(respond) {
  const calls = []
  return {
    name: 'fake',
    calls,
    async generate(request) {
      calls.push(request)
      const out = await respond(request)
      return request.schema ? request.schema.parse(out) : out
    },
  }
}

/**
 * Gemini's chat model with structured output: the reply must match the zod schema or it fails.
 * "Busy" answers (429, 500, 503) are tried once more after a short pause, within the same time limit.
 */
export function createGeminiChatModel({ apiKey, model = 'gemini-3.5-flash-lite', fetchImpl = fetch, timeoutMs = 6_000, retryDelayMs = 400 }) {
  return {
    name: 'gemini',
    model,
    /** file: { mime, data (base64) }, read together with the input. */
    async generate({ system, input, schema, maxOutputTokens = 1024, file = null }) {
      const signal = AbortSignal.timeout(file ? 20_000 : timeoutMs)
      const call = () => fetchImpl(`${GEMINI}${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: JSON.stringify(input) }, ...(file ? [{ inlineData: { mimeType: file.mime, data: file.data } }] : [])] }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens,
            // Short answers from given text need no long thinking: about 1 second instead of 2.5 (measured 25 Dec 2026).
            ...(model.startsWith('gemini-3') ? { thinkingConfig: { thinkingLevel: 'minimal' } } : {}),
            responseMimeType: 'application/json',
            responseJsonSchema: z.toJSONSchema(schema),
          },
        }),
      }).catch((err) => {
        if (signal.aborted) throw err
        return { ok: false, status: 503 } // the connection dropped: like "busy", tried once more
      })
      let res = await call()
      if ([429, 500, 503].includes(res.status)) {
        await new Promise((r) => setTimeout(r, retryDelayMs))
        res = await call()
      }
      if (!res.ok) throw Object.assign(new Error(`gemini ${res.status}`), { status: res.status })
      const body = await res.json()
      const candidate = body.candidates?.[0]
      if (candidate?.finishReason !== 'STOP') throw new Error(`gemini finish ${candidate?.finishReason ?? 'none'}`)
      const raw = (candidate.content?.parts ?? []).map((p) => p.text ?? '').join('')
      return schema.parse(JSON.parse(raw))
    },
  }
}

/**
 * { chat, embeddings } for the agent: Gemini only when explicitly switched on, else local and no chat model.
 * chatTimeoutMs: the WhatsApp agent waits longer than the website chat (customers expect a pause there).
 */
export function agentModelsFromEnv(env = process.env, { chatTimeoutMs } = {}) {
  if (env.SITE_AGENT_AI === 'gemini') {
    if (!env.GEMINI_API_KEY) throw new Error('SITE_AGENT_AI=gemini needs GEMINI_API_KEY.')
    return {
      chat: createGeminiChatModel({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_MODEL || undefined, ...(chatTimeoutMs ? { timeoutMs: chatTimeoutMs } : {}) }),
      embeddings: new GeminiEmbeddings({ apiKey: env.GEMINI_API_KEY, model: env.GEMINI_EMBEDDING_MODEL || undefined }),
    }
  }
  if (env.SITE_AGENT_AI && env.SITE_AGENT_AI !== 'local') throw new Error(`Unknown SITE_AGENT_AI "${env.SITE_AGENT_AI}" (use local or gemini).`)
  return { chat: null, embeddings: new LocalEmbeddings() }
}
