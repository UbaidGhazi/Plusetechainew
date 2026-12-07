import { describe, it, expect, vi, afterEach } from 'vitest'
import { DEMO_REPLY_LIMIT, DEMO_SITE, SITE_ASSISTANT, demoBusinessById } from '@pulse/shared'
import { buildApp } from '../src/app.js'
import { createAnthropicDemoProvider, createScriptedDemoProvider, demoProviderFromEnv } from '../src/demo/providers.js'

// POST /api/demo/chat: public website chat and receptionist demos. No database needed.

let app
afterEach(async () => {
  await app?.close()
  app = null
})

async function start(options = {}) {
  app = buildApp({ demoRateLimit: { max: 1000, timeWindow: '1 minute' }, ...options })
  await app.ready()
  return app
}

const sessionId = () => crypto.randomUUID()
const ask = (message, id = sessionId(), extra = {}) =>
  app.inject({ method: 'POST', url: '/api/demo/chat', payload: { mode: 'website', sessionId: id, message, ...extra } })

/** A stand-in model provider: picks a fixed FAQ and reports usage. */
const fakeModel = (pick, usage = { inputTokens: 1000, outputTokens: 50 }) => ({
  name: 'anthropic',
  pickFaq: vi.fn(async () => ({ index: pick, usage })),
})

describe('POST /api/demo/chat (scripted)', () => {
  it('answers with the approved FAQ text and counts replies on the server', async () => {
    await start()
    const res = await ask('What are your office hours?')
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ state: 'ok', reply: DEMO_SITE.faqs[0].answer, repliesLeft: DEMO_REPLY_LIMIT - 1, source: 'scripted' })
  })

  it.each(['How much does it cost?', 'Is the condo available Saturday?', 'Should I invest now?', 'Can you fix my roof?'])('hands off "%s"', async (q) => {
    await start()
    const body = (await ask(q)).json()
    expect(body).toMatchObject({ state: 'handoff', reply: null })
  })

  it('after 10 replies in a session the 11th message gets no reply', async () => {
    await start()
    const id = sessionId()
    for (let i = 0; i < DEMO_REPLY_LIMIT; i++) expect((await ask('What are your office hours?', id)).json().state).toBe('ok')
    expect((await ask('Where is your office located?', id)).json()).toEqual({ state: 'limit', reply: null, repliesLeft: 0, source: 'server' })
    // Another session is unaffected.
    expect((await ask('Where is your office located?')).json().state).toBe('ok')
  })

  it('answers the Deskavo assistant (mode site) from Deskavo’s own approved answers only', async () => {
    await start()
    const site = { mode: 'site' }
    const channels = (await ask('Which channels do you work with?', sessionId(), site)).json()
    expect(channels).toMatchObject({ state: 'ok', reply: SITE_ASSISTANT.faqs[1].answer })
    // A sample business's FAQ is not one of Deskavo's answers.
    expect((await ask('Is there parking at the office?', sessionId(), site)).json()).toMatchObject({ state: 'handoff', reply: null })
    expect((await ask('How much does Deskavo cost?', sessionId(), site)).json()).toMatchObject({ state: 'handoff', reply: null })
  })

  it('refuses bad input: long messages, missing session, unknown mode', async () => {
    await start()
    expect((await ask('x'.repeat(501))).statusCode).toBe(422)
    expect((await ask('hi', 'not-a-uuid')).statusCode).toBe(422)
    expect((await ask('hi', sessionId(), { mode: 'admin' })).statusCode).toBe(422)
  })

  it('refuses writes from another site', async () => {
    await start()
    const res = await app.inject({
      method: 'POST',
      url: '/api/demo/chat',
      headers: { origin: 'https://evil.example', host: 'localhost' },
      payload: { mode: 'website', sessionId: sessionId(), message: 'hours?' },
    })
    expect(res.statusCode).toBe(403)
  })

  it('is rate limited per IP', async () => {
    await start({ demoRateLimit: { max: 2, timeWindow: '1 minute' } })
    expect((await ask('hours?')).statusCode).toBe(200)
    expect((await ask('hours?')).statusCode).toBe(200)
    expect((await ask('hours?')).statusCode).toBe(429)
  })
})

describe('POST /api/demo/chat (model provider)', () => {
  it('sends the approved text of the FAQ the model picked, word for word', async () => {
    const provider = fakeModel(3)
    await start({ demoProvider: provider })
    const body = (await ask('Can I leave my car somewhere when I visit?')).json()
    expect(body).toMatchObject({ state: 'ok', reply: DEMO_SITE.faqs[3].answer, source: 'model' })
    expect(provider.pickFaq).toHaveBeenCalledWith(expect.objectContaining({ faqs: DEMO_SITE.faqs, message: 'Can I leave my car somewhere when I visit?' }))
  })

  it('never asks the model about prices, availability or advice', async () => {
    const provider = fakeModel(0)
    await start({ demoProvider: provider })
    expect((await ask('What is the price of the condo?')).json()).toMatchObject({ state: 'handoff', source: 'rule' })
    expect(provider.pickFaq).not.toHaveBeenCalled()
  })

  it('a model "none" is a handoff', async () => {
    await start({ demoProvider: fakeModel(null) })
    expect((await ask('Tell me a joke')).json()).toMatchObject({ state: 'handoff', source: 'model' })
  })

  it('falls back to scripted answers when the model fails, and logs no message text', async () => {
    const lines = []
    const write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => lines.push(String(chunk)) && true)
    const provider = { name: 'anthropic', pickFaq: vi.fn(async () => Promise.reject(Object.assign(new Error('boom'), { status: 529 }))) }
    app = buildApp({ demoProvider: provider, demoRateLimit: { max: 1000, timeWindow: '1 minute' }, logger: true })
    await app.ready()
    const body = (await ask('Is there parking at the office? my number is 555 0100')).json()
    write.mockRestore()
    expect(body).toMatchObject({ state: 'ok', reply: DEMO_SITE.faqs[3].answer, source: 'scripted' })
    const log = lines.join('\n')
    expect(log).toContain('demo provider failed')
    expect(log).not.toContain('parking')
    expect(log).not.toContain('555 0100')
  })

  it('switches to scripted answers once the daily budget is spent, and back the next day', async () => {
    let t = Date.parse('2026-12-07T12:00:00Z')
    // Each call costs 1,000,000 input tokens = US$0.10 at Haiku 5.5 prices.
    const provider = fakeModel(0, { inputTokens: 1_000_000, outputTokens: 0 })
    await start({ demoProvider: provider, demoDailyBudgetUsd: 0.2, now: () => t })
    expect((await ask('What are your office hours?')).json().source).toBe('model')
    expect((await ask('What are your office hours?')).json().source).toBe('model')
    expect((await ask('What are your office hours?')).json().source).toBe('scripted')
    expect(provider.pickFaq).toHaveBeenCalledTimes(2)
    t += 24 * 60 * 60_000
    expect((await ask('What are your office hours?')).json().source).toBe('model')
  })
})

describe('POST /api/demo/chat (receptionist)', () => {
  const call = (businessId, message) => ask(message, sessionId(), { mode: 'receptionist', businessId })

  it("answers only from the chosen business's FAQs", async () => {
    await start()
    const auto = demoBusinessById('auto')
    expect((await call('auto', 'Can I drop off my car after hours?')).json()).toMatchObject({ state: 'ok', reply: auto.faqs[4].answer })
    // The auto shop's question to the realty office, and the website's FAQ, both hand off.
    expect((await call('realty', 'Do you service electric or hybrid cars?')).json()).toMatchObject({ state: 'handoff', reply: null })
    expect((await call('realty', 'Do you offer virtual tours?')).json()).toMatchObject({ state: 'handoff', reply: null })
    expect((await call('auto', 'How much are new brakes?')).json()).toMatchObject({ state: 'handoff', source: 'rule' })
  })

  it("gives the model that business's FAQs, and rejects an unknown business", async () => {
    const model = fakeModel(0)
    await start({ demoProvider: model })
    const body = (await call('realty', 'When are you open?')).json()
    expect(body).toMatchObject({ state: 'ok', reply: demoBusinessById('realty').faqs[0].answer, source: 'model' })
    expect(model.pickFaq.mock.calls[0][0].faqs).toBe(demoBusinessById('realty').faqs)
    expect((await call('bank', 'hi')).statusCode).toBe(422)
    expect((await ask('hi', sessionId(), { mode: 'receptionist' })).statusCode).toBe(422)
  })
})

describe('demo providers', () => {
  it('uses the scripted provider when no key is set, and Claude when one is', () => {
    expect(demoProviderFromEnv({}).name).toBe('scripted')
    const p = demoProviderFromEnv({ ANTHROPIC_API_KEY: 'test-key-not-real' })
    expect(p).toMatchObject({ name: 'anthropic', model: 'claude-haiku-5-5' })
  })

  it('the scripted provider returns the index of the matching FAQ', async () => {
    expect(await createScriptedDemoProvider().pickFaq({ faqs: DEMO_SITE.faqs, message: 'Do you handle rentals?' })).toEqual({ index: 7 })
  })

  it('the Claude provider sends the FAQs and rules as a cached system prompt and maps the pick', async () => {
    const parse = vi.fn(async () => ({ stop_reason: 'end_turn', parsed_output: { faq: 2 }, usage: { input_tokens: 10, output_tokens: 5 } }))
    const p = createAnthropicDemoProvider({ client: { messages: { parse } } })
    expect(await p.pickFaq({ faqs: DEMO_SITE.faqs, message: 'Weekends?', history: ['hours?'] })).toEqual({ index: 1, usage: { inputTokens: 10, outputTokens: 5 } })
    const req = parse.mock.calls[0][0]
    expect(req.model).toBe('claude-haiku-5-5')
    expect(req.max_tokens).toBe(1024)
    expect(req.output_config.effort).toBe('low')
    expect(req.system[0].text).toContain(DEMO_SITE.faqs[24].question)
    expect(req.system[0].text).toContain('never write an answer yourself')
    expect(req.system[0].cache_control).toEqual({ type: 'ephemeral' })
    expect(req.messages[0].content).toContain('<visitor_message>\nWeekends?\n</visitor_message>')
  })

  it.each([
    [{ stop_reason: 'refusal', parsed_output: null }, null],
    [{ stop_reason: 'max_tokens', parsed_output: { faq: 1 } }, null],
    [{ stop_reason: 'end_turn', parsed_output: { faq: 0 } }, null],
    [{ stop_reason: 'end_turn', parsed_output: { faq: 99 } }, null],
  ])('the Claude provider treats %j as a handoff', async (response, index) => {
    const parse = vi.fn(async () => ({ usage: { input_tokens: 1, output_tokens: 1 }, ...response }))
    const p = createAnthropicDemoProvider({ client: { messages: { parse } } })
    expect((await p.pickFaq({ faqs: DEMO_SITE.faqs, message: 'x' })).index).toBe(index)
  })
})
