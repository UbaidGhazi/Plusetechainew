import { describe, it, expect } from 'vitest'
import { clickToChatLink, whatsappDigits } from './whatsapp.js'

describe('clickToChatLink', () => {
  it('builds a wa.me link from any common way of writing the number', () => {
    expect(whatsappDigits('+1 (555) 010-0200')).toBe('15550100200')
    expect(whatsappDigits('0015550100200')).toBe('15550100200')
    expect(clickToChatLink('+1 555 010 0200')).toBe('https://wa.me/15550100200')
  })

  it('adds the prefilled message, encoded', () => {
    expect(clickToChatLink('+1 555 010 0200', { text: 'Hi! I found you online & have a question.' })).toBe(
      'https://wa.me/15550100200?text=Hi!%20I%20found%20you%20online%20%26%20have%20a%20question.',
    )
  })

  it('refuses local numbers, voice numbers and long messages', () => {
    expect(() => clickToChatLink('555 0200')).toThrow(/international/)
    expect(() => clickToChatLink('0555 010 0200')).toThrow(/international/)
    expect(() => clickToChatLink('+1 555 010 0100', { voiceNumbers: ['+1 555 010 0100'] })).toThrow(/voice receptionist number/)
    expect(() => clickToChatLink('+1 555 010 0200', { text: 'x'.repeat(301) })).toThrow(/300/)
  })
})
