import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { runCall } from './bridge.js'

// Stand-in sockets: the bridge is tested without the network or any key.
class FakeSocket extends EventEmitter {
  readyState = 1
  sent = []
  send(data) {
    this.sent.push(Buffer.isBuffer(data) ? data : JSON.parse(data))
  }
  close() {
    this.readyState = 3
    this.emit('close')
  }
  json(msg) {
    this.emit('message', Buffer.from(JSON.stringify(msg)), false)
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0))
const SETTINGS = { type: 'Settings', agent: { greeting: 'Hello' } }

function setup(overrides = {}) {
  const twilio = new FakeSocket()
  const agent = new FakeSocket()
  const hooks = {
    start: vi.fn(async () => ({ settings: SETTINGS, context: { callSid: 'CA1' } })),
    functionCall: vi.fn(async () => ({ content: 'saved' })),
    hangup: vi.fn(async () => {}),
    failed: vi.fn(async () => {}),
    ended: vi.fn(async () => {}),
    ...overrides,
  }
  runCall({ twilio, openAgent: () => agent, hooks, keepAliveMs: 60_000, hangupTimeoutMs: 50, fillerAfterMs: 20 })
  return { twilio, agent, hooks }
}

async function started(overrides) {
  const s = setup(overrides)
  s.twilio.json({ event: 'start', start: { streamSid: 'MZ1', callSid: 'CA1', customParameters: { token: 't' } } })
  await flush()
  return s
}

describe('voice bridge', () => {
  it('sends the settings after Deepgram says Welcome, and caller audio once they are applied', async () => {
    const { twilio, agent, hooks } = await started()
    expect(hooks.start).toHaveBeenCalledWith({ callSid: 'CA1', streamSid: 'MZ1', parameters: { token: 't' }, transcript: [] })
    twilio.json({ event: 'media', media: { payload: Buffer.from([1, 2]).toString('base64') } })
    expect(agent.sent).toEqual([]) // nothing before Welcome
    agent.json({ type: 'Welcome' })
    expect(agent.sent[0]).toEqual(SETTINGS)
    agent.json({ type: 'SettingsApplied' })
    expect(agent.sent[1]).toEqual(Buffer.from([1, 2])) // queued audio, as raw bytes
    twilio.json({ event: 'media', media: { payload: Buffer.from([3]).toString('base64') } })
    expect(agent.sent[2]).toEqual(Buffer.from([3]))
  })

  it("plays the agent's audio to the caller as base64 media", async () => {
    const { twilio, agent } = await started()
    agent.emit('message', Buffer.from([9, 8, 7]), true)
    expect(twilio.sent).toEqual([{ event: 'media', streamSid: 'MZ1', media: { payload: Buffer.from([9, 8, 7]).toString('base64') } }])
  })

  it('clears the agent audio when the caller starts talking', async () => {
    const { twilio, agent } = await started()
    agent.json({ type: 'UserStartedSpeaking' })
    expect(twilio.sent).toEqual([{ event: 'clear', streamSid: 'MZ1' }])
  })

  it('answers function calls through the hooks, and skips cancelled or server-side ones', async () => {
    const { agent, hooks } = await started()
    agent.json({ type: 'SettingsApplied' })
    agent.json({ type: 'FunctionCallRequest', functions: [
      { id: 'f1', name: 'book_demo', arguments: '{"name":"Sara"}', client_side: true },
      { id: 'f2', name: 'server_fn', arguments: '{}', client_side: false },
    ] })
    await flush()
    expect(hooks.functionCall).toHaveBeenCalledTimes(1)
    expect(hooks.functionCall.mock.calls[0][0]).toMatchObject({ name: 'book_demo', args: { name: 'Sara' }, context: { callSid: 'CA1', streamSid: 'MZ1' } })
    expect(agent.sent.at(-1)).toEqual({ type: 'FunctionCallResponse', id: 'f1', name: 'book_demo', content: 'saved' })

    let release
    hooks.functionCall.mockImplementationOnce(() => new Promise((r) => (release = r)))
    agent.json({ type: 'FunctionCallRequest', functions: [{ id: 'f3', name: 'take_message', arguments: '{}', client_side: true }] })
    agent.json({ type: 'FunctionCallCancelled', functions: [{ id: 'f3', name: 'take_message' }] })
    release({ content: 'late' })
    await flush()
    expect(agent.sent.some((m) => m.id === 'f3')).toBe(false)
  })

  it('a failed action still answers, so the agent can offer a message instead', async () => {
    const { agent } = await started({ functionCall: vi.fn(async () => { throw new Error('db down') }) })
    agent.json({ type: 'FunctionCallRequest', functions: [{ id: 'f1', name: 'book_demo', arguments: 'not json', client_side: true }] })
    await flush()
    expect(agent.sent.at(-1).content).toMatch(/take a message/)
  })

  it('hangs up after the goodbye has played (Twilio mark), and reports the transcript once', async () => {
    const { twilio, agent, hooks } = await started({ functionCall: vi.fn(async () => ({ content: 'ok', after: 'hangup' })) })
    agent.json({ type: 'ConversationText', role: 'user', content: 'Bye' })
    agent.json({ type: 'ConversationText', role: 'assistant', content: 'Goodbye!' })
    agent.json({ type: 'FunctionCallRequest', functions: [{ id: 'f1', name: 'end_call', arguments: '{}', client_side: true }] })
    await flush()
    agent.json({ type: 'AgentAudioDone' })
    expect(twilio.sent.at(-1)).toEqual({ event: 'mark', streamSid: 'MZ1', mark: { name: 'deskavo-after' } })
    twilio.json({ event: 'mark', mark: { name: 'deskavo-after' } })
    await flush()
    expect(hooks.hangup).toHaveBeenCalledTimes(1)
    twilio.json({ event: 'stop' })
    await flush()
    expect(hooks.ended).toHaveBeenCalledTimes(1)
    expect(hooks.ended.mock.calls[0][0]).toMatchObject({ reason: 'agent_hung_up', transcript: [{ role: 'caller', text: 'Bye' }, { role: 'agent', text: 'Goodbye!' }] })
  })

  it('transfers after "connecting you" has played', async () => {
    const transfer = vi.fn(async () => {})
    const { twilio, agent, hooks } = await started({ transfer, functionCall: vi.fn(async () => ({ content: 'ok', after: 'transfer' })) })
    agent.json({ type: 'FunctionCallRequest', functions: [{ id: 'f1', name: 'transfer_to_human', arguments: '{}', client_side: true }] })
    await flush()
    expect(transfer).not.toHaveBeenCalled()
    agent.json({ type: 'AgentAudioDone' })
    twilio.json({ event: 'mark', mark: { name: 'deskavo-after' } })
    await flush()
    expect(transfer).toHaveBeenCalledTimes(1)
    expect(hooks.hangup).not.toHaveBeenCalled()
    expect(hooks.ended.mock.calls[0][0].reason).toBe('transferred')
  })

  it('hangs up anyway if the goodbye never finishes', async () => {
    const { agent, hooks } = await started({ functionCall: vi.fn(async () => ({ content: 'ok', after: 'hangup' })) })
    agent.json({ type: 'FunctionCallRequest', functions: [{ id: 'f1', name: 'end_call', arguments: '{}', client_side: true }] })
    await new Promise((r) => setTimeout(r, 80))
    expect(hooks.hangup).toHaveBeenCalledTimes(1)
  })

  it('a Deepgram error or drop runs the fallback for the caller, then ends', async () => {
    const { agent, hooks } = await started()
    agent.json({ type: 'Error', code: 'FAILED_TO_THINK', description: 'x' })
    await flush()
    expect(hooks.failed).toHaveBeenCalledWith(expect.objectContaining({ callSid: 'CA1' }), 'agent_error:FAILED_TO_THINK')
    expect(hooks.ended.mock.calls[0][0].reason).toBe('agent_error:FAILED_TO_THINK')

    const second = await started()
    second.agent.close()
    await flush()
    expect(second.hooks.failed.mock.calls[0][1]).toBe('agent_closed')
  })

  it('refuses a stream the API does not accept, without opening Deepgram', async () => {
    const openAgent = vi.fn()
    const twilio = new FakeSocket()
    const hooks = { start: vi.fn(async () => null), ended: vi.fn() }
    runCall({ twilio, openAgent, hooks })
    twilio.json({ event: 'start', start: { streamSid: 'MZ1', callSid: 'CA1', customParameters: {} } })
    await flush()
    expect(openAgent).not.toHaveBeenCalled()
    expect(twilio.readyState).toBe(3)
    expect(hooks.ended).not.toHaveBeenCalled()
  })

  it('warns a minute before the time limit, then says goodbye and hangs up', async () => {
    vi.useFakeTimers()
    try {
      const twilio = new FakeSocket()
      const agent = new FakeSocket()
      const hooks = { start: vi.fn(async () => ({ settings: SETTINGS, context: { callSid: 'CA1' } })), hangup: vi.fn(async () => {}), ended: vi.fn(async () => {}) }
      runCall({ twilio, openAgent: () => agent, hooks, keepAliveMs: 600_000, hangupTimeoutMs: 5_000, maxCallMs: 120_000 })
      twilio.json({ event: 'start', start: { streamSid: 'MZ1', callSid: 'CA1', customParameters: {} } })
      await vi.advanceTimersByTimeAsync(0)
      await vi.advanceTimersByTimeAsync(60_000)
      expect(agent.sent.at(-1)).toMatchObject({ type: 'InjectAgentMessage', message: expect.stringMatching(/nearly out of time/) })
      await vi.advanceTimersByTimeAsync(60_000)
      expect(agent.sent.at(-1)).toMatchObject({ type: 'InjectAgentMessage', message: expect.stringMatching(/goodbye/) })
      agent.json({ type: 'AgentAudioDone' })
      twilio.json({ event: 'mark', mark: { name: 'deskavo-after' } })
      await vi.advanceTimersByTimeAsync(0)
      expect(hooks.hangup).toHaveBeenCalledTimes(1)
      expect(hooks.ended.mock.calls[0][0].reason).toBe('time_limit')
    } finally {
      vi.useRealTimers()
    }
  })

  it('says something short when the answer is slow, and nothing when it is quick', async () => {
    const wait = () => new Promise((r) => setTimeout(r, 40))
    const { agent } = await started()
    agent.json({ type: 'ConversationText', role: 'user', content: 'What do you do?' })
    await wait()
    expect(agent.sent).toEqual([{ type: 'InjectAgentMessage', message: expect.any(String), behavior: 'queue' }])

    agent.json({ type: 'ConversationText', role: 'user', content: 'And the price?' })
    agent.emit('message', Buffer.from([1]), true) // the answer's audio
    await wait()
    agent.json({ type: 'ConversationText', role: 'user', content: 'Well' })
    agent.json({ type: 'UserStartedSpeaking' }) // the caller goes on
    await wait()
    expect(agent.sent).toHaveLength(1)
  })

  it('does not hang up on the end of a filler, only after the goodbye', async () => {
    const { twilio, agent } = await started({ functionCall: vi.fn(async () => ({ content: 'ok', after: 'hangup' })) })
    agent.json({ type: 'ConversationText', role: 'user', content: 'Bye' })
    await new Promise((r) => setTimeout(r, 40))
    agent.json({ type: 'FunctionCallRequest', functions: [{ id: 'f1', name: 'end_call', arguments: '{}', client_side: true }] })
    await flush()
    agent.json({ type: 'AgentAudioDone' })
    expect(twilio.sent).toEqual([])
    agent.json({ type: 'AgentAudioDone' })
    expect(twilio.sent.at(-1).event).toBe('mark')
  })

  it('tells a broken connection from a hang-up, and keeps pronunciation marks out of the transcript', async () => {
    const { twilio, agent, hooks } = await started()
    agent.json({ type: 'ConversationText', role: 'assistant', content: 'Thanks for calling \\{"word": "Deskavo", "pronounce": "dˈɛsk"\\}, hello' })
    twilio.close()
    await flush()
    expect(hooks.ended.mock.calls[0][0]).toMatchObject({ reason: 'connection_lost', transcript: [{ role: 'agent', text: 'Thanks for calling Deskavo, hello' }] })
  })

  it('keypad 0 tells the agent the caller wants a person', async () => {
    const { twilio, agent } = await started()
    twilio.json({ event: 'dtmf', dtmf: { digit: '0' } })
    expect(agent.sent).toEqual([]) // not before the agent is ready
    agent.json({ type: 'SettingsApplied' })
    twilio.json({ event: 'dtmf', dtmf: { digit: '5' } })
    twilio.json({ event: 'dtmf', dtmf: { digit: '0' } })
    expect(agent.sent).toEqual([{ type: 'InjectUserMessage', content: expect.stringMatching(/pressed 0/) }])
  })

  it('keeps the AI settings out of the context the hooks see', async () => {
    const { agent, hooks } = await started()
    agent.json({ type: 'FunctionCallRequest', functions: [{ id: 'f1', name: 'check_hours', arguments: '{}', client_side: true }] })
    await flush()
    expect(hooks.functionCall.mock.calls[0][0].context.settings).toBeUndefined()
  })
})
