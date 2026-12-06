import { createHmac, timingSafeEqual } from 'node:crypto'

// Time-based one-time codes (RFC 6238: SHA-1, 6 digits, 30-second steps), the same codes an
// authenticator app shows. Used by the dev auth provider and by tests; Supabase does its own.

function base32Decode(text) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const ch of text.replace(/=+$/, '').toUpperCase()) {
    const v = alphabet.indexOf(ch)
    if (v < 0) throw new Error('Invalid base32 secret')
    bits += v.toString(2).padStart(5, '0')
  }
  const bytes = []
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2))
  return Buffer.from(bytes)
}

export function totp(secret, time = Date.now()) {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(time / 30_000)))
  const hmac = createHmac('sha1', base32Decode(secret)).update(counter).digest()
  const offset = hmac[hmac.length - 1] & 0xf
  const n = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000
  return n.toString().padStart(6, '0')
}

/** Accepts the current code and the one either side of it, to allow for clock drift. */
export function verifyTotp(secret, code, time = Date.now()) {
  return [-1, 0, 1].some((step) => {
    const expected = Buffer.from(totp(secret, time + step * 30_000))
    const given = Buffer.from(String(code))
    return given.length === expected.length && timingSafeEqual(given, expected)
  })
}
