import { EventEmitter } from 'node:events'
import { generateKeyPairSync, sign } from 'node:crypto'
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { WebSocket } from 'ws'
import { createDb, migrate, seed, IDS } from '@pulse/db'
import { buildApp } from '../src/app.js'
import { telnyxPublicKey, validTelnyxSignature } from '../src/voice/telnyx.js'
import { signCallToken, verifyCallToken } from '../src/voice/twilio.js'

// Telnyx as the receptionist's phone: signed webhooks, the stream, and changing a live call, with
// stand-ins for Telnyx's API and Deepgram's socket (no network, no real keys; the key pair is made here).

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const PUBLIC_KEY = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64')
const SECRET = 'telnyx-test-secret-0123456789abcdef'
const NOW = Date.parse('2026-12-21T20:00:00Z') // Monday, 3 pm in Toronto
const signature = (timestamp, rawBody) => sign(null, Buffer.from(`${timestamp}|${rawBody}`), privateKey).toString('base64')
const until = async (check) => {
  while (!check()) await new Promise((r) => setTimeout(r, 10))
}

class FakeAgent extends EventEmitter {
  readyState = 1
  sent = []
  send(data) {
    this.sent.push(Buffer.isBuffer(data) ? data : JSON.parse(data))
  }
  close() {
    this.readyState = 3
  }
  json(msg) {
    this.emit('message', Buffer.from(JSON.stringify(msg)), false)
  }
}

describe('Telnyx signatures', () => {
  const key = telnyxPublicKey(PUBLIC_KEY)
  const timestamp = String(NOW / 1000)
  const check = (over = {}) => validTelnyxSignature(key, { timestamp, signature: signature(timestamp, 'a=1'), rawBody: 'a=1', now: NOW, ...over })

  it('accepts what Telnyx signed, and nothing changed, missing or old', () => {
    expect(check()).toBe(true)
    expect(check({ rawBody: 'a=2' })).toBe(false)
    expect(check({ signature: undefined })).toBe(false)
    expect(check({ signature: 'bm90IGEgc2lnbmF0dXJl' })).toBe(false)
    expect(check({ timestamp: undefined })).toBe(false)
    expect(check({ now: NOW + 6 * 60_000 })).toBe(false)
  })

  it('says so when the public key is not one', () => {
    expect(() => telnyxPublicKey('KEY0123')).toThrow(/TELNYX_PUBLIC_KEY/)
    expect(() => telnyxPublicKey(undefined)).toThrow(/TELNYX_PUBLIC_KEY/)
  })
})

describe('calls through Telnyx', () => {
  let db
  let app
  const agents = []
  const requests = []

  beforeAll(async () => {
    db = await createDb({ url: '' })
    await migrate(db)
    await seed(db)
    app = buildApp({
      db,
      autoDeliver: false,
      inquiryBusinessId: IDS.businesses.pulse,
      now: () => NOW,
      voiceAgent: {
        deepgramKey: 'unused', geminiKey: 'unused', secret: SECRET, publicUrl: 'https://voice.example.test',
        telnyx: {
          apiKey: 'telnyx-test-key', publicKey: PUBLIC_KEY, phone: '+15550100199',
          fetchImpl: async (url, init) => {
            requests.push({ url, auth: init.headers.Authorization, texml: new URLSearchParams(init.body).get('Texml') })
            return new Response('{}', { status: 200 })
          },
        },
        staffNumber: '+15550100100',
        openAgent: () => {
          const a = new FakeAgent()
          agents.push(a)
          return a
        },
      },
    })
    await app.listen({ port: 0, host: '127.0.0.1' })
  }, 60_000)
  afterAll(async () => {
    await app?.close()
    await db?.close()
  })

  function post(url, params, { signed = true } = {}) {
    const payload = new URLSearchParams(params).toString()
    const timestamp = String(NOW / 1000)
    return app.inject({
      method: 'POST', url, payload,
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...(signed ? { 'telnyx-timestamp': timestamp, 'telnyx-signature-ed25519': signature(timestamp, payload) } : {}) },
    })
  }
  const incoming = (CallSid) => post('/api/voice/telnyx/incoming', { AccountSid: 'acc-1', CallSid, From: '+15550100123', To: '+15550100199' })
  const streamPath = (body) => new URL(body.match(/<Stream url="([^"]+)"/)[1]).search

  /** The caller's side of the stream, with Telnyx's own start message (no streamSid, another call id). */
  async function connect(search) {
    const phone = new WebSocket(`ws://127.0.0.1:${app.server.address().port}/api/voice/stream${search}`)
    const heard = []
    phone.on('message', (m) => heard.push(JSON.parse(m.toString())))
    await new Promise((r) => phone.once('open', r))
    phone.send(JSON.stringify({ event: 'start', stream_id: 's1', start: { call_control_id: 'v3:other', media_format: { encoding: 'PCMU', sample_rate: 8000, channels: 1 } } }))
    return { phone, heard }
  }
  async function talking(callSid) {
    const before = agents.length
    const line = await connect(streamPath((await incoming(callSid)).body))
    await until(() => agents.length > before)
    const agent = agents.at(-1)
    agent.json({ type: 'Welcome' })
    agent.json({ type: 'SettingsApplied' })
    return { ...line, agent }
  }

  it('refuses unsigned calls, and Twilio’s routes while Telnyx is the phone', async () => {
    expect((await post('/api/voice/telnyx/incoming', { AccountSid: 'acc-1', CallSid: 'v3:x', From: '+15550100123' }, { signed: false })).statusCode).toBe(403)
    expect((await post('/api/voice/twilio/incoming', { CallSid: 'CA1' })).statusCode).toBe(503)
    expect((await post('/api/voice/telnyx/incoming', { CallSid: 'v3:x' })).statusCode).toBe(400) // no account to act under
  })

  it('answers with a stream that carries μ-law both ways', async () => {
    const res = await incoming('v3:answer')
    expect(res.statusCode).toBe(200)
    expect(res.body).toContain('<Connect><Stream url="wss://voice.example.test/api/voice/stream?token=')
    expect(res.body).toContain('codec="PCMU" bidirectionalMode="rtp" bidirectionalCodec="PCMU" enableReconnect="false"')
    const token = res.body.match(/name="token" value="([^"]+)"/)[1]
    expect(verifyCallToken(SECRET, token, { now: NOW })).toMatchObject({ c: 'v3:answer', f: '+15550100123', a: 'acc-1' })
  })

  it('runs a call: audio both ways, barge-in, and hanging up after the goodbye', async () => {
    const { phone, heard, agent } = await talking('v3:whole-call')
    phone.send(JSON.stringify({ event: 'media', media: { track: 'inbound', payload: Buffer.from([7, 8]).toString('base64') } }))
    await until(() => agent.sent.some(Buffer.isBuffer))
    expect(agent.sent.find(Buffer.isBuffer)).toEqual(Buffer.from([7, 8]))

    agent.emit('message', Buffer.from([1, 2, 3]), true)
    agent.json({ type: 'UserStartedSpeaking' })
    await until(() => heard.length === 2)
    expect(heard).toEqual([{ event: 'media', media: { payload: Buffer.from([1, 2, 3]).toString('base64') } }, { event: 'clear' }])

    agent.json({ type: 'FunctionCallRequest', functions: [{ id: 'f1', name: 'end_call', arguments: '{}', client_side: true }] })
    await until(() => agent.sent.some((m) => m.type === 'FunctionCallResponse'))
    agent.json({ type: 'AgentAudioDone' })
    await until(() => heard.length === 3)
    phone.send(JSON.stringify({ event: 'mark', stream_id: 's1', mark: heard[2].mark }))
    await until(() => requests.length === 1)
    expect(requests[0]).toMatchObject({ url: 'https://api.telnyx.com/v2/texml/Accounts/acc-1/Calls/v3%3Awhole-call', auth: 'Bearer telnyx-test-key' })
    expect(requests[0].texml).toContain('<Hangup/>')
    phone.close()
  })

  it('lets a stream token in once, and never a token made for something else', async () => {
    const search = streamPath((await incoming('v3:once')).body)
    const count = agents.length + 1
    const first = await connect(search)
    await until(() => agents.length === count)
    const closed = async (query) => {
      const { phone } = await connect(query)
      if (phone.readyState !== 3) await new Promise((r) => phone.once('close', r))
    }
    await closed(search)
    await closed(`?token=${signCallToken(SECRET, { c: 'v3:once', f: '+15550100123' }, { now: NOW })}`) // a transfer token
    await closed('')
    expect(agents.length).toBe(count)
    first.phone.close()
  })

  it('puts a caller whose line dropped back through once, with the conversation so far', async () => {
    requests.length = 0
    const first = await incoming('v3:drop')
    const count = agents.length
    const { phone } = await connect(streamPath(first.body))
    await until(() => agents.length > count)
    const firstAgent = agents.at(-1)
    firstAgent.json({ type: 'Welcome' })
    firstAgent.json({ type: 'ConversationText', role: 'user', content: 'My name is Sande' })
    const dropped = first.body.match(/<Redirect method="POST">([^<]+)</)[1].replace('https://voice.example.test', '')
    phone.terminate()
    expect((await post(dropped, { AccountSid: 'acc-1', CallSid: 'v3:another' })).statusCode).toBe(403)

    const again = await post(dropped, { AccountSid: 'acc-1', CallSid: 'v3:drop' })
    expect(again.body).not.toContain('<Redirect') // a second drop gets the apology
    expect(again.body).toContain('having trouble')
    const before = agents.length
    const line = await connect(streamPath(again.body))
    await until(() => agents.length > before)
    const agent = agents.at(-1)
    agent.json({ type: 'Welcome' })
    const { greeting, think, speak } = agent.sent[0].agent
    expect(greeting).toMatch(/cut off/)
    expect(speak).toEqual(firstAgent.sent[0].agent.speak) // the same voice, so the same name
    expect(think[0].prompt).toContain('Caller: My name is Sande')

    agent.json({ type: 'Error', code: 'FAILED_TO_THINK' }) // fails again: no third try
    await until(() => requests.length === 1)
    expect(requests[0].texml).toContain('having trouble')
    line.phone.close()
  })

  it('an agent that fails mid-call is replaced by a fresh one', async () => {
    requests.length = 0
    const { phone, agent } = await talking('v3:think')
    agent.json({ type: 'Error', code: 'FAILED_TO_THINK' })
    await until(() => requests.length === 1)
    expect(verifyCallToken(SECRET, requests[0].texml.match(/name="token" value="([^"]+)"/)[1], { now: NOW })).toMatchObject({ c: 'v3:think', r: 'dropped', a: 'acc-1' })
    phone.close()
  })

  it('transfers to the team with a briefing, and takes the caller back when nobody answers', async () => {
    requests.length = 0
    const { phone, heard, agent } = await talking('v3:transfer')
    agent.json({ type: 'FunctionCallRequest', functions: [{ id: 'f1', name: 'transfer_to_human', arguments: '{"reason":"pricing"}', client_side: true }] })
    await until(() => agent.sent.some((m) => m.type === 'FunctionCallResponse'))
    agent.json({ type: 'AgentAudioDone' })
    await until(() => heard.length === 1)
    phone.send(JSON.stringify({ event: 'mark', mark: heard[0].mark }))
    await until(() => requests.length === 1)
    phone.close()
    const { texml } = requests[0]
    expect(texml).toContain('callerId="+15550100199"')
    const path = (pattern) => texml.match(pattern)[1].replace('https://voice.example.test', '')

    const briefing = await post(path(/<Number url="([^"]+)"/), { CallSid: 'v3:child' })
    expect(briefing.body).toMatch(/<Gather numDigits="1" timeout="6" action="[^"]+" method="POST"><Say>Deskavo A I call\. The caller wants: pricing\. Press 1 to take the call\.<\/Say><\/Gather><Hangup\/>/)
    const accept = briefing.body.match(/action="([^"]+)"/)[1].replace('https://voice.example.test', '')

    const result = path(/action="([^"]+)"/)
    const missed = await post(result, { AccountSid: 'acc-1', CallSid: 'v3:transfer', DialCallStatus: 'no-answer' })
    const back = missed.body.match(/name="token" value="([^"]+)"/)[1]
    expect(verifyCallToken(SECRET, back, { now: NOW })).toMatchObject({ c: 'v3:transfer', r: 'no_answer', a: 'acc-1' })
    // A voicemail picks up and nobody presses 1: Telnyx calls that completed, the caller still comes back.
    const voicemail = await post(result, { AccountSid: 'acc-1', CallSid: 'v3:transfer', DialCallStatus: 'completed' })
    expect(voicemail.body).toContain('<Stream')
    expect((await post(accept, { CallSid: 'v3:child', Digits: '5' })).body).toContain('<Hangup/>')
    // A person presses 1: connected, and the call ends with them.
    expect((await post(accept, { CallSid: 'v3:child', Digits: '1' })).body).toContain('<Response></Response>')
    expect((await post(result, { AccountSid: 'acc-1', CallSid: 'v3:transfer', DialCallStatus: 'completed' })).body).toContain('<Hangup/>')
  })
})
