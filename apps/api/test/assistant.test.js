import { describe, it, expect, vi, afterEach } from 'vitest'
import { PLANS, SITE_ASSISTANT, formatCad, siteKnowledgeText } from '@pulse/shared'
import { buildApp } from '../src/app.js'
import { ASSISTANT_REPLY_LIMIT } from '../src/routes/assistant.js'
import { assistantProviderFromEnv, createGeminiAssistant } from '../src/assistant/providers.js'

// POST /api/assistant/chat: the live Deskavo assistant. No database, no network: the model is a fake.

let app
afterEach(async () => {
  await app?.close()
  app = null
})

async function start(options = {}) {
  app = buildApp({ assistantRateLimit: { max: 1000, timeWindow: '1 minute' }, ...options })
  await app.ready()
  return app
}

const sessionId = () => crypto.randomUUID()
const ask = (message, id = sessionId()) => app.inject({ method: 'POST', url: '/api/assistant/chat', payload: { sessionId: id, message } })
const fakeModel = (impl) => ({ name: 'gemini', reply: vi.fn(impl) })

describe('POST /api/assistant/chat', () => {
  it('without a key, answers from Deskavo’s approved answers and points prices to the pricing page', async () => {
    await start()
    expect((await ask('Which channels do you work with?')).json()).toMatchObject({ state: 'ok', reply: SITE_ASSISTANT.faqs[1].answer, action: 'none', source: 'scripted' })
    expect((await ask('How much does it cost?')).json()).toMatchObject({ state: 'ok', action: 'pricing', source: 'scripted' })
    expect((await ask('Can you fix my roof?')).json()).toMatchObject({ state: 'ok', action: 'demo', source: 'scripted' })
  })

  it('sends the model Deskavo’s facts, the message and the chat so far, and returns its reply', async () => {
    const model = fakeModel(async ({ message }) => ({ text: `About: ${message}`, action: 'pricing' }))
    await start({ assistantProvider: model })
    const id = sessionId()
    expect((await ask('How much is it?', id)).json()).toEqual({ state: 'ok', reply: 'About: How much is it?', action: 'pricing', repliesLeft: ASSISTANT_REPLY_LIMIT - 1, source: 'model' })
    await ask('And setup?', id)
    const second = model.reply.mock.calls[1][0]
    expect(second.knowledge).toBe(siteKnowledgeText())
    expect(second.history).toEqual([{ role: 'visitor', text: 'How much is it?' }, { role: 'assistant', text: 'About: How much is it?' }])
    expect(second.message).toBe('And setup?')
  })

  it('never sends a reply that mentions the private founding offer', async () => {
    await start({ assistantProvider: fakeModel(async () => ({ text: 'Founding clients pay C$50 a month!', action: 'none' })) })
    const body = (await ask('Do you have a discount?')).json()
    expect(body.reply).not.toMatch(/C\$50|founding/i)
    expect(body.source).toBe('scripted')
  })

  it('uses the scripted answers when the model fails, and after the daily cap', async () => {
    await start({ assistantProvider: fakeModel(async () => Promise.reject(Object.assign(new Error('down'), { status: 503 }))) })
    expect((await ask('What is Deskavo?')).json()).toMatchObject({ state: 'ok', reply: SITE_ASSISTANT.faqs[0].answer, source: 'scripted' })
    await app.close()

    const model = fakeModel(async () => ({ text: 'Model reply', action: 'none' }))
    await start({ assistantProvider: model, assistantDailyMax: 2 })
    expect((await ask('What is Deskavo?')).json().source).toBe('model')
    expect((await ask('What is Deskavo?')).json().source).toBe('model')
    expect((await ask('What is Deskavo?')).json().source).toBe('scripted')
    expect(model.reply).toHaveBeenCalledTimes(2)
  })

  it('stops after the reply limit in one chat; another chat is unaffected', async () => {
    await start({ assistantProvider: fakeModel(async () => ({ text: 'ok', action: 'none' })) })
    const id = sessionId()
    for (let i = 0; i < ASSISTANT_REPLY_LIMIT; i++) expect((await ask('hi', id)).json().state).toBe('ok')
    expect((await ask('hi', id)).json()).toEqual({ state: 'limit', reply: null, action: 'demo', source: 'server' })
    expect((await ask('hi')).json().state).toBe('ok')
  })

  it('refuses bad input and writes from another site', async () => {
    await start()
    expect((await ask('x'.repeat(501))).statusCode).toBe(422)
    expect((await ask('hi', 'not-a-uuid')).statusCode).toBe(422)
    const res = await app.inject({ method: 'POST', url: '/api/assistant/chat', headers: { origin: 'https://evil.example' }, payload: { sessionId: sessionId(), message: 'hi' } })
    expect(res.statusCode).toBe(403)
  })
})

describe('Gemini provider', () => {
  const okResponse = (payload, finishReason = 'STOP') =>
    new Response(JSON.stringify({ candidates: [{ finishReason, content: { parts: [{ text: JSON.stringify(payload) }] } }] }), { status: 200 })

  it('sends the key in a header (never the URL), the rules and facts as instructions, and parses the reply', async () => {
    const fetchImpl = vi.fn(async () => okResponse({ reply: ' Hello ', action: 'demo' }))
    const g = createGeminiAssistant({ apiKey: 'test-key', model: 'm1', fetchImpl })
    const r = await g.reply({ knowledge: 'FACTS', history: [{ role: 'visitor', text: 'a' }, { role: 'assistant', text: 'b' }], message: 'c' })
    expect(r).toEqual({ text: 'Hello', action: 'demo' })
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/m1:generateContent')
    expect(url).not.toContain('test-key')
    expect(init.headers['x-goog-api-key']).toBe('test-key')
    const body = JSON.parse(init.body)
    expect(body.systemInstruction.parts[0].text).toContain('FACTS')
    expect(body.contents.map((c) => c.role)).toEqual(['user', 'model', 'user'])
    expect(body.contents[2].parts[0].text).toContain('<visitor_message>\nc\n</visitor_message>')
  })

  it('treats an unknown action as none, and errors, cut-off or empty replies as failures', async () => {
    expect(await createGeminiAssistant({ apiKey: 'k', fetchImpl: async () => okResponse({ reply: 'x', action: 'book' }) }).reply({ knowledge: '', message: 'q' })).toEqual({ text: 'x', action: 'none' })
    await expect(createGeminiAssistant({ apiKey: 'k', fetchImpl: async () => new Response('{}', { status: 429 }) }).reply({ knowledge: '', message: 'q' })).rejects.toThrow('gemini 429')
    await expect(createGeminiAssistant({ apiKey: 'k', fetchImpl: async () => okResponse({ reply: 'x', action: 'none' }, 'MAX_TOKENS') }).reply({ knowledge: '', message: 'q' })).rejects.toThrow()
    await expect(createGeminiAssistant({ apiKey: 'k', fetchImpl: async () => okResponse({ reply: '  ', action: 'none' }) }).reply({ knowledge: '', message: 'q' })).rejects.toThrow()
  })

  it('retries once when Google is busy, but not on other errors', async () => {
    const busyThenOk = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 503 })).mockResolvedValueOnce(okResponse({ reply: 'Back', action: 'none' }))
    expect(await createGeminiAssistant({ apiKey: 'k', fetchImpl: busyThenOk }).reply({ knowledge: '', message: 'q' })).toEqual({ text: 'Back', action: 'none' })
    expect(busyThenOk).toHaveBeenCalledTimes(2)

    const alwaysBusy = vi.fn(async () => new Response('{}', { status: 503 }))
    await expect(createGeminiAssistant({ apiKey: 'k', fetchImpl: alwaysBusy }).reply({ knowledge: '', message: 'q' })).rejects.toThrow('gemini 503')
    expect(alwaysBusy).toHaveBeenCalledTimes(2)

    const badRequest = vi.fn(async () => new Response('{}', { status: 400 }))
    await expect(createGeminiAssistant({ apiKey: 'k', fetchImpl: badRequest }).reply({ knowledge: '', message: 'q' })).rejects.toThrow('gemini 400')
    expect(badRequest).toHaveBeenCalledTimes(1)
  })

  it('is used only when GEMINI_API_KEY is set', () => {
    expect(assistantProviderFromEnv({}).name).toBe('scripted')
    expect(assistantProviderFromEnv({ GEMINI_API_KEY: 'k' }).name).toBe('gemini')
  })
})

describe('Deskavo product facts', () => {
  it('carry every plan’s price from plans.js and never the private offer', () => {
    const text = siteKnowledgeText()
    for (const p of PLANS) expect(text).toContain(`${p.name}: ${formatCad(p.monthlyCents)}/month`)
    expect(text).not.toMatch(/C\$50(?![0-9])|founding/i)
  })
})
