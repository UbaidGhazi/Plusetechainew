import { describe, expect, it } from 'vitest'
import { decodeSample, decodeToFloats, encodeFloats, encodeSample, fromBase64, toBase64 } from './mulaw.js'

describe('μ-law', () => {
  it('matches the G.711 reference values', () => {
    expect(encodeSample(0)).toBe(0xff)
    expect(encodeSample(-1)).toBe(0x7f)
    expect(encodeSample(32767)).toBe(0x80)
    expect(encodeSample(-32768)).toBe(0x00)
    expect(decodeSample(0xff)).toBe(0)
    expect(decodeSample(0x80)).toBe(32124)
    expect(decodeSample(0x00)).toBe(-32124)
  })

  it('round-trips speech-level audio within μ-law precision', () => {
    const floats = Float32Array.from({ length: 160 }, (_, i) => 0.5 * Math.sin(i / 5))
    const back = decodeToFloats(encodeFloats(floats))
    for (let i = 0; i < floats.length; i++) expect(Math.abs(back[i] - floats[i])).toBeLessThan(0.02)
  })

  it('base64 round-trips bytes', () => {
    const bytes = Uint8Array.from([0, 1, 127, 128, 255])
    expect(fromBase64(toBase64(bytes))).toEqual(bytes)
  })
})
