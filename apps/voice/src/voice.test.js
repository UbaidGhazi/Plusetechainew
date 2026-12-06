import { describe, it, expect } from 'vitest'
import { createVoiceSimulator, signEvent, verifySignature, SIGNATURE_HEADER, ATTEMPT_HEADER } from '../index.js'

const SECRET = 'test-secret-0123456789abcdef0123456789'

describe('signed events', () => {
  const body = JSON.stringify({ id: 'e1', type: 'call.started', callId: 'c1' })
  const now = Date.parse('2026-12-06T15:00:00Z')

  it('accepts its own signature', () => {
    expect(verifySignature(SECRET, body, signEvent(SECRET, body, { now }), { now })).toBe('ok')
  })

  it('refuses a changed body, another secret, a stale or a missing signature', () => {
    const sig = signEvent(SECRET, body, { now })
    expect(verifySignature(SECRET, body.replace('c1', 'c2'), sig, { now })).toBe('mismatch')
    expect(verifySignature('another-secret', body, sig, { now })).toBe('mismatch')
    expect(verifySignature(SECRET, body, sig, { now: now + 301_000 })).toBe('stale')
    expect(verifySignature(SECRET, body, undefined, { now })).toBe('missing')
    expect(verifySignature(SECRET, body, 't=abc,v1=zz', { now })).toBe('malformed')
  })
})

describe('simulated provider', () => {
  it('signs every event, keeps the event id across retries and reports failed deliveries', async () => {
    const seen = []
    let fail = 2
    const failures = []
    const sim = createVoiceSimulator({
      secret: SECRET,
      deliver: async (body, headers) => {
        seen.push({ id: JSON.parse(body).id, attempt: headers[ATTEMPT_HEADER], ok: verifySignature(SECRET, body, headers[SIGNATURE_HEADER]) })
        if (fail-- > 0) return { status: 503 }
        return { status: 200, json: { actions: [{ type: 'say', text: 'Hello' }, { type: 'gather', input: 'digits' }], aiSecondsLeft: null } }
      },
      onDeliveryFailed: (f) => failures.push(f),
    })
    const call = await sim.call('+15550100100', { callId: 'c-1' })
    expect(seen.map((s) => s.id)).toEqual(['c-1:1', 'c-1:1', 'c-1:1'])
    expect(seen.map((s) => s.attempt)).toEqual(['1', '2', '3'])
    expect(seen.every((s) => s.ok === 'ok')).toBe(true)
    expect(call.heard).toEqual(['Hello'])
    expect(failures).toEqual([])

    fail = 10
    await call.press('1')
    expect(failures).toEqual([{ eventId: 'c-1:2', type: 'call.input', callId: 'c-1', status: 503 }])
    expect(sim.failedDeliveries).toHaveLength(1)
  })
})
