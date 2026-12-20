// G.711 μ-law, the phone audio format Twilio and Deepgram use (8 kHz, one byte a sample). The admin's
// browser test phone speaks it so a test call goes through exactly the path a real call does.

const BIAS = 0x84
const CLIP = 32635

/** One 16-bit sample (-32768..32767) to one μ-law byte. */
export function encodeSample(sample) {
  let s = Math.max(-CLIP, Math.min(CLIP, Math.round(sample)))
  const sign = s < 0 ? 0x80 : 0
  if (sign) s = -s
  s += BIAS
  let exponent = 7
  for (let mask = 0x4000; (s & mask) === 0 && exponent > 0; mask >>= 1) exponent--
  const mantissa = (s >> (exponent + 3)) & 0x0f
  return ~(sign | (exponent << 4) | mantissa) & 0xff
}

/** One μ-law byte to one 16-bit sample. */
export function decodeSample(byte) {
  const u = ~byte & 0xff
  const exponent = (u >> 4) & 0x07
  const magnitude = ((((u & 0x0f) << 3) + BIAS) << exponent) - BIAS
  return u & 0x80 ? -magnitude : magnitude
}

/** Float samples (-1..1) to μ-law bytes. */
export function encodeFloats(floats) {
  const out = new Uint8Array(floats.length)
  for (let i = 0; i < floats.length; i++) out[i] = encodeSample(floats[i] * 32767)
  return out
}

/** μ-law bytes to float samples (-1..1). */
export function decodeToFloats(bytes) {
  const out = new Float32Array(bytes.length)
  for (let i = 0; i < bytes.length; i++) out[i] = decodeSample(bytes[i]) / 32768
  return out
}

export const toBase64 = (bytes) => {
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i])
  return btoa(s)
}
export const fromBase64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
