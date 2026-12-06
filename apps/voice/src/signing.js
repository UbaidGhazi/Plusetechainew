import { createHmac, timingSafeEqual } from 'node:crypto'

// Signed provider events (handoff page 6). The provider adapter signs the exact body it sends:
//   x-pulse-voice-signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">
// The secret lives only in server environment variables (VOICE_WEBHOOK_SECRET), never in a browser.
// Old signatures are refused so a captured event cannot be replayed later.

export const SIGNATURE_HEADER = 'x-pulse-voice-signature'
export const ATTEMPT_HEADER = 'x-pulse-voice-attempt'
export const SIGNATURE_TOLERANCE_SECONDS = 300

const hmac = (secret, timestamp, body) => createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')

/** The signature header value for a raw body. */
export function signEvent(secret, body, { now = Date.now() } = {}) {
  const t = Math.floor(now / 1000)
  return `t=${t},v1=${hmac(secret, t, body)}`
}

/** 'ok', or why the signature was refused: 'missing', 'malformed', 'stale' or 'mismatch'. */
export function verifySignature(secret, body, header, { now = Date.now(), tolerance = SIGNATURE_TOLERANCE_SECONDS } = {}) {
  if (!header) return 'missing'
  const parts = Object.fromEntries(
    String(header)
      .split(',')
      .map((p) => p.trim().split('='))
      .filter((p) => p.length === 2),
  )
  const t = Number(parts.t)
  if (!Number.isInteger(t) || !/^[0-9a-f]{64}$/.test(parts.v1 ?? '')) return 'malformed'
  if (Math.abs(now / 1000 - t) > tolerance) return 'stale'
  const expected = Buffer.from(hmac(secret, t, body), 'hex')
  const given = Buffer.from(parts.v1, 'hex')
  return expected.length === given.length && timingSafeEqual(expected, given) ? 'ok' : 'mismatch'
}
