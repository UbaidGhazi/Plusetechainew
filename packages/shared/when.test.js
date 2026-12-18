import { describe, expect, it } from 'vitest'
import { checkWhen, daysInMonth } from './when.js'

// 18 December 2026, 2:00 pm in Toronto (a Friday).
const now = new Date('2026-12-18T19:00:00Z')
const check = (text) => checkWhen(text, { now, timeZone: 'America/Toronto' })
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

describe('checkWhen', () => {
  it('refuses 30 and 31 February in every way of writing it', () => {
    for (const text of ['30 Feb', 'feb 30', '30th of February', '31 février', '30/02', '2026-02-30', 'Monday 30 feb at 3pm']) {
      const r = check(text)
      expect(r.ok, text).toBe(false)
      expect(r.en).toMatch(/February has 28 days/)
    }
  })

  it('knows the length of every month', () => {
    const lengths = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    const newYear = (text) => checkWhen(text, { now: new Date('2027-01-01T15:00:00Z') })
    lengths.forEach((days, i) => {
      expect(daysInMonth(2027, i + 1)).toBe(days)
      expect(newYear(`${days} ${MONTHS[i]} 2027`).ok, `${days} ${MONTHS[i]}`).toBe(true)
      expect(newYear(`${days + 1} ${MONTHS[i]} 2027`).ok, `${days + 1} ${MONTHS[i]}`).toBe(false)
    })
    expect(check('31 April').en).toBe('There is no 31 April: April has 30 days. Which day do you mean?')
  })

  it('handles 29 February and leap years', () => {
    expect(daysInMonth(2028, 2)).toBe(29)
    expect(daysInMonth(2100, 2)).toBe(28)
    expect(daysInMonth(2000, 2)).toBe(29)
    expect(check('29 February').en).toMatch(/^There is no 29 February 2027: 2027 is not a leap year/)
    expect(check('29 Feb 2028').ok).toBe(false) // more than a year ahead
    expect(checkWhen('29 Feb', { now: new Date('2027-12-01T15:00:00Z') })).toMatchObject({ ok: true, label: 'Tuesday 29 February 2028' })
  })

  it('writes the date in full, taking the next time a day without a year comes round', () => {
    expect(check('14 January 10am')).toMatchObject({ ok: true, label: 'Thursday 14 January 2027, 10am' })
    expect(check('december 22 at 3 pm')).toMatchObject({ ok: true, label: 'Tuesday 22 December 2026, 3 pm' })
    expect(check('4/5')).toMatchObject({ ok: true, label: 'Tuesday 4 May 2027' })
    expect(check('12/25')).toMatchObject({ ok: true, label: 'Friday 25 December 2026' })
  })

  it('refuses past dates, far dates, month 13 and impossible times', () => {
    expect(check('17 December 2026').en).toMatch(/has already passed/)
    expect(check('5 March 2028').en).toBe('Please choose a date within the next 12 months.')
    expect(check('14/13').en).toMatch(/There is no month 13/)
    expect(check('Tuesday 25 pm').en).toMatch(/There is no 25 pm/)
    expect(check('tomorrow 14:75').ok).toBe(false)
    expect(check('today at 9 am').en).toMatch(/already passed/)
    expect(check('today at 5 pm').ok).toBe(true)
  })

  it('catches a weekday that does not match the date', () => {
    const r = check('Tuesday 30 December')
    expect(r.ok).toBe(false)
    expect(r.en).toBe('30 December 2026 is a Wednesday, not a Tuesday. Which do you mean: Wednesday 30 December, or another Tuesday?')
    expect(check('Wednesday 30 December').ok).toBe(true)
  })

  it('leaves words without a date as they are', () => {
    for (const text of ['Tuesday afternoon', 'tomorrow morning', 'any weekday after 3 pm', 'mardi après-midi']) expect(check(text)).toEqual({ ok: true, label: text })
  })
})
