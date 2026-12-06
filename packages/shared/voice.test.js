import { describe, it, expect } from 'vitest'
import { callbackNumber, hoursInWords, menuChoice, voiceEventSchema, wantsCallback } from './voice.js'

const NAMES = ['Harbour Business A', 'Harbour Business B']

describe('menuChoice', () => {
  it('reads key presses, numbers said aloud and a business name', () => {
    expect(menuChoice('1', NAMES)).toBe(0)
    expect(menuChoice('2', NAMES)).toBe(1)
    expect(menuChoice('option two please', NAMES)).toBe(1)
    expect(menuChoice('harbour business a', NAMES)).toBe(0)
  })

  it('treats anything else as unclear, never guessing', () => {
    for (const input of ['', '3', '0', '#', 'umm', 'one or two', 'Harbour Business']) expect(menuChoice(input, NAMES)).toBeNull()
  })
})

describe('callbackNumber', () => {
  it('accepts 10 to 15 digits from keys or speech', () => {
    expect(callbackNumber('555 010 9999')).toBe('5550109999')
    expect(callbackNumber('+1 (555) 010-9999')).toBe('15550109999')
    expect(callbackNumber('five five five zero one zero nine nine nine nine')).toBe('5550109999')
    expect(callbackNumber('12345')).toBeNull()
    expect(callbackNumber('no thanks')).toBeNull()
  })
})

describe('hoursInWords', () => {
  it('groups days with the same hours', () => {
    const day = { open: '09:00', close: '17:30' }
    expect(hoursInWords({ mon: day, tue: day, wed: day, thu: day, fri: day, sat: { open: '10:00', close: '14:00' }, sun: null })).toBe(
      'Monday to Friday, 9 am to 5:30 pm; Saturday, 10 am to 2 pm',
    )
    expect(hoursInWords({})).toBeNull()
  })
})

describe('wantsCallback and voiceEventSchema', () => {
  it('spots a request to leave a message', () => {
    expect(wantsCallback('Can someone call me back?')).toBe(true)
    expect(wantsCallback('callback')).toBe(true)
    expect(wantsCallback('What are your hours?')).toBe(false)
  })

  it('accepts only known event types and safe ids', () => {
    expect(voiceEventSchema.safeParse({ id: 'e:1', type: 'call.started', callId: 'c1', to: '+15550100100' }).success).toBe(true)
    expect(voiceEventSchema.safeParse({ id: 'e 1', type: 'call.started', callId: 'c1' }).success).toBe(false)
    expect(voiceEventSchema.safeParse({ id: 'e1', type: 'call.recorded', callId: 'c1' }).success).toBe(false)
  })
})
