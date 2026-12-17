import { describe, it, expect, vi, afterEach } from 'vitest'
import { createGateway, createWhatsAppSimulator, digitsOf, turnId, verifySignature, SIGNATURE_HEADER, ATTEMPT_HEADER } from '../index.js'
import { loadConfig } from '../src/config.js'
import { customerJid, typingMs } from '../src/baileys.js'

const SECRET = 'test-secret-0123456789'
const BUSINESS = '15550100300'

/** An API stand-in: records every event and answers "You said: …". */
function fakeApi({ fail = 0 } = {}) {
  const events = []
  const attempts = []
  let failures = fail
  const deliver = async (body, headers) => {
    attempts.push(headers[ATTEMPT_HEADER])
    expect(verifySignature(SECRET, body, headers[SIGNATURE_HEADER])).toBe('ok')
    if (failures-- > 0) return { status: 503 }
    const event = JSON.parse(body)
    events.push(event)
    const text = event.parts?.map((p) => p.text ?? `[${p.kind}]`).join(' / ')
    return { status: 200, json: { actions: event.type === 'message' ? [{ type: 'send', text: `You said: ${text}` }] : [] } }
  }
  return { deliver, events, attempts }
}

describe('whatsapp gateway', () => {
  afterEach(() => vi.useRealTimers())

  it('sends a signed event and delivers the reply to the right phone', async () => {
    const api = fakeApi()
    const sim = createWhatsAppSimulator({ secret: SECRET, deliver: api.deliver, businessNumber: BUSINESS })
    expect(sim.phone('15550109001', 'Dana').says('Do you clean ovens?')).toBe('queued')
    await sim.settle()
    expect(api.events).toEqual([
      expect.objectContaining({ type: 'message', channelNumber: BUSINESS, from: '15550109001', name: 'Dana', parts: [expect.objectContaining({ kind: 'text', text: 'Do you clean ovens?' })] }),
    ])
    expect(sim.inbox('15550109001')).toEqual(['You said: Do you clean ovens?'])
  })

  it('answers only allowlisted phones, and never groups or broadcasts', async () => {
    const api = fakeApi()
    const sim = createWhatsAppSimulator({ secret: SECRET, deliver: api.deliver, businessNumber: BUSINESS, allow: ['+1 555 010 9001'] })
    expect(sim.phone('15550109002').says('hello')).toBe('ignored:not-allowed')
    expect(sim.groupMessage('hello all')).toBe('ignored:not-a-chat')
    expect(sim.phone('15550109001').says('hi')).toBe('queued')
    await sim.settle()
    expect(api.events).toHaveLength(1)
    expect(sim.inbox('15550109002')).toEqual([])
  })

  it('ignores a message delivered twice', async () => {
    const api = fakeApi()
    const sim = createWhatsAppSimulator({ secret: SECRET, deliver: api.deliver, businessNumber: BUSINESS })
    const phone = sim.phone('15550109001')
    expect(phone.repeats('ABC', 'hi')).toBe('queued')
    expect(phone.repeats('ABC', 'hi')).toBe('ignored:duplicate')
    await sim.settle()
    expect(api.events).toHaveLength(1)
  })

  it('groups messages sent in a row into one turn, with one reply', async () => {
    vi.useFakeTimers()
    const api = fakeApi()
    const sim = createWhatsAppSimulator({ secret: SECRET, deliver: api.deliver, businessNumber: BUSINESS, batchMs: 4000 })
    const phone = sim.phone('15550109001')
    phone.says('hi')
    await vi.advanceTimersByTimeAsync(1000)
    phone.says('do you clean')
    await vi.advanceTimersByTimeAsync(1000)
    phone.says('ovens?')
    await vi.advanceTimersByTimeAsync(3900)
    expect(api.events).toHaveLength(0) // still waiting for more
    await vi.advanceTimersByTimeAsync(200)
    await sim.settle()
    expect(api.events).toHaveLength(1)
    expect(api.events[0].parts.map((p) => p.text)).toEqual(['hi', 'do you clean', 'ovens?'])
    expect(sim.inbox('15550109001')).toEqual(['You said: hi / do you clean / ovens?'])
  })

  it('keeps two phones apart and answers each in order', async () => {
    const api = fakeApi()
    const sim = createWhatsAppSimulator({ secret: SECRET, deliver: api.deliver, businessNumber: BUSINESS })
    sim.phone('15550109001').says('one')
    sim.phone('15550109002').says('two')
    sim.phone('15550109001').says('three')
    await sim.settle()
    expect(sim.inbox('15550109001')).toEqual(['You said: one', 'You said: three'])
    expect(sim.inbox('15550109002')).toEqual(['You said: two'])
  })

  it('retries a failed delivery with the same event id', async () => {
    const api = fakeApi({ fail: 2 })
    const sim = createWhatsAppSimulator({ secret: SECRET, deliver: api.deliver, businessNumber: BUSINESS })
    sim.phone('15550109001').says('hello')
    await sim.settle()
    expect(api.attempts).toEqual(['1', '2', '3'])
    expect(api.events).toHaveLength(1)
    expect(api.events[0].id).toBe(turnId([api.events[0].parts[0].id]))
  })

  it('passes voice notes on with their audio, and photos as "other"', async () => {
    const api = fakeApi()
    const sim = createWhatsAppSimulator({ secret: SECRET, deliver: api.deliver, businessNumber: BUSINESS })
    sim.phone('15550109001').sendsVoice('OggS-fake-audio', { seconds: 7 })
    sim.phone('15550109002').sendsPhoto()
    await sim.settle()
    const parts = api.events.map((e) => e.parts[0])
    const voice = parts.find((p) => p.kind === 'voice')
    const photo = parts.find((p) => p.kind !== 'voice')
    expect(voice).toMatchObject({ kind: 'voice', seconds: 7, mime: 'audio/ogg; codecs=opus', audio: Buffer.from('OggS-fake-audio').toString('base64') })
    expect(photo).toMatchObject({ kind: 'other' })
  })

  it('tells the API when staff write from the business phone, and ignores its own replies', async () => {
    const api = fakeApi()
    const sent = []
    const gateway = createGateway({
      secret: SECRET,
      deliver: api.deliver,
      batchMs: 0,
      transport: { send: async (chat, text) => (sent.push(text), 'OUT-1') },
    })
    gateway.setChannelNumber(BUSINESS)
    gateway.receive({ id: 'IN-1', chat: '15550109001@s.whatsapp.net', from: '15550109001@s.whatsapp.net', kind: 'text', text: 'hi' })
    await gateway.drain()
    expect(gateway.receive({ id: 'OUT-1', chat: '15550109001@s.whatsapp.net', from: '15550109001@s.whatsapp.net', fromMe: true, kind: 'text', text: 'You said: hi' })).toBe('ignored:ours')
    expect(gateway.receive({ id: 'STAFF-1', chat: '15550109001@s.whatsapp.net', from: '15550109001@s.whatsapp.net', fromMe: true, kind: 'text', text: 'I will call you' })).toBe('staff')
    await gateway.drain()
    expect(api.events.map((e) => e.type)).toEqual(['message', 'staff_message'])
    expect(api.events[1]).toMatchObject({ channelNumber: BUSINESS, to: '15550109001' })
  })

  it('reports the link status and QR codes for its own number', async () => {
    const api = fakeApi()
    const gateway = createGateway({ secret: SECRET, deliver: api.deliver })
    await gateway.qr('2@abc') // number not set yet: nothing is sent
    gateway.setChannelNumber('+1 555 010 0300')
    await gateway.qr('2@abc,def')
    await gateway.connection('connected')
    expect(api.events.map((e) => [e.type, e.channelNumber])).toEqual([['qr', BUSINESS], ['connection', BUSINESS]])
    expect(api.events[0].qr).toBe('2@abc,def')
    expect(api.events[1].status).toBe('connected')
  })

  it('reads digits from numbers and WhatsApp ids, and prefers the phone number over a LID', () => {
    expect(digitsOf('+1 (555) 010-9001')).toBe('15550109001')
    expect(digitsOf('15550109001:3@s.whatsapp.net')).toBe('15550109001')
    expect(customerJid({ remoteJid: '123456789@lid', remoteJidAlt: '15550109001@s.whatsapp.net' })).toBe('15550109001@s.whatsapp.net')
    expect(customerJid({ remoteJid: '15550109001@s.whatsapp.net' })).toBe('15550109001@s.whatsapp.net')
    expect(typingMs('hi')).toBeGreaterThanOrEqual(900)
    expect(typingMs('x'.repeat(1000))).toBe(3000)
  })
})

describe('gateway settings', () => {
  const base = { WHATSAPP_WEBHOOK_SECRET: SECRET, WA_ALLOWED_NUMBERS: '+15550109001, 15550109002', WA_NUMBER: '+1 555 010 0300' }

  it('keeps the link files outside the repo and OneDrive', () => {
    expect(() => loadConfig({ ...base, WA_DATA_DIR: 'C:/Users/me/deskavo-whatsapp' }, { repoRoot: 'C:/work/repo' })).not.toThrow()
    expect(() => loadConfig({ ...base, WA_DATA_DIR: 'C:/work/repo/.data/wa' }, { repoRoot: 'C:/work/repo' })).toThrow(/outside the repo/)
    expect(() => loadConfig({ ...base, WA_DATA_DIR: 'C:/Users/me/OneDrive/wa' }, { repoRoot: 'C:/work/repo' })).toThrow(/OneDrive/)
  })

  it('needs a secret and an allowlist', () => {
    expect(() => loadConfig({ WA_DATA_DIR: 'C:/x' }, { repoRoot: 'C:/work/repo' })).toThrow(/WHATSAPP_WEBHOOK_SECRET/)
    const c = loadConfig({ ...base, WA_DATA_DIR: 'C:/x' }, { repoRoot: 'C:/work/repo' })
    expect(c.allow).toEqual(['+15550109001', '15550109002'])
    expect(c.batchMs).toBe(4000)
    expect(c.number).toBe('15550100300')
    expect(() => loadConfig({ ...base, WA_NUMBER: 'abc', WA_DATA_DIR: 'C:/x' }, { repoRoot: 'C:/work/repo' })).toThrow(/WA_NUMBER/)
  })
})
