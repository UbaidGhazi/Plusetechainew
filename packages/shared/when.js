// Checks the day and time a visitor asks for (appointment and demo requests, website chat and
// WhatsApp). A request is never booked by the agent; this only stops impossible or unhelpful
// dates reaching the team: 30 February, 31 April, 29 February outside a leap year, month 13,
// 25 pm, a date or a time today that has passed, a date more than a year ahead, or a weekday that
// does not match the date ("Tuesday 30 December" when that is a Wednesday).
//
//   checkWhen(text, { now, timeZone }) -> { ok: true, label } | { ok: false, en, fr }
//
// label is what goes on the lead: the visitor's words, with the date written out in full when
// one was given ("Wednesday 30 December 2026, 3 pm"). Dates without a year take the next time that
// day comes round. Numbers like 4/5 are read day first (4 May) unless that cannot be a date.

const MONTHS = [
  ['january', 'jan', 'janvier', 'janv'],
  ['february', 'feb', 'février', 'fevrier', 'févr', 'fevr'],
  ['march', 'mar', 'mars'],
  ['april', 'apr', 'avril', 'avr'],
  ['may', 'mai'],
  ['june', 'jun', 'juin'],
  ['july', 'jul', 'juillet', 'juil'],
  ['august', 'aug', 'août', 'aout'],
  ['september', 'sep', 'sept', 'septembre'],
  ['october', 'oct', 'octobre'],
  ['november', 'nov', 'novembre'],
  ['december', 'dec', 'décembre', 'decembre', 'déc'],
]
const MONTH_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MONTH_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
const DAY_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const DAY_FR = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']
const WEEKDAYS = [
  /\b(sun(day)?|dimanche)\b/i,
  /\b(mon(day)?|lundi)\b/i,
  /\b(tue(s|sday)?|mardi)\b/i,
  /\b(wed(nesday)?|mercredi)\b/i,
  /\b(thu(r|rs|rsday)?|jeudi)\b/i,
  /\b(fri(day)?|vendredi)\b/i,
  /\b(sat(urday)?|samedi)\b/i,
]

const MONTH_WORD = MONTHS.flat().sort((a, b) => b.length - a.length).join('|')
const DAY_MONTH = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th|er)?\\s*(?:of\\s+)?(${MONTH_WORD})\\b\\.?(?:,?\\s*(\\d{4}))?`, 'i')
const MONTH_DAY = new RegExp(`\\b(${MONTH_WORD})\\b\\.?\\s*(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s*(\\d{4}))?`, 'i')
const ISO = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/
const NUMERIC = /\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2}|\d{4}))?\b/
const CLOCK = /\b(\d{1,2})(?:[:h.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)(?=\W|$)|\b(\d{1,2})[:h](\d{2})\b/i
const TODAY = /\b(today|tonight|aujourd'hui|ce soir)\b/i

const monthIndex = (word) => MONTHS.findIndex((names) => names.includes(word.toLowerCase().replace(/\.$/, '')))
const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
export const daysInMonth = (year, month) => [31, isLeap(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]

/** Year, month, day, hour and minute now in a time zone. */
function partsIn(timeZone, now) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
      .formatToParts(now)
      .map((x) => [x.type, Number(x.value)]),
  )
  return p
}

const dayNumber = (y, m, d) => Date.UTC(y, m - 1, d) / 864e5
const weekday = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).getUTCDay()

/** The date the text names, as { day, month, year|null }, or null when it names none. */
function dateIn(text) {
  let m = text.match(ISO)
  if (m) return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) }
  m = text.match(DAY_MONTH)
  if (m) return { day: Number(m[1]), month: monthIndex(m[2]) + 1, year: m[3] ? Number(m[3]) : null }
  m = text.match(MONTH_DAY)
  if (m) return { day: Number(m[2]), month: monthIndex(m[1]) + 1, year: m[3] ? Number(m[3]) : null }
  m = text.replace(CLOCK, ' ').match(NUMERIC)
  if (m) {
    const a = Number(m[1])
    const b = Number(m[2])
    const year = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : null
    return b > 12 && a <= 12 ? { day: b, month: a, year } : { day: a, month: b, year }
  }
  return null
}

/** The time the text names, as { hour (0-23), minute, words }, { bad } or null. */
function timeIn(text) {
  const m = text.match(CLOCK)
  if (!m) return null
  if (m[3]) {
    const h = Number(m[1])
    const min = m[2] ? Number(m[2]) : 0
    const pm = /^p/i.test(m[3])
    if (h < 1 || h > 12 || min > 59) return { bad: m[0].trim() }
    return { hour: (h % 12) + (pm ? 12 : 0), minute: min, words: m[0].trim() }
  }
  const h = Number(m[4])
  const min = Number(m[5])
  if (h > 23 || min > 59) return { bad: m[0].trim() }
  return { hour: h, minute: min, words: m[0].trim() }
}

const fail = (en, fr) => ({ ok: false, en, fr })
const longEn = (y, m, d) => `${DAY_EN[weekday(y, m, d)]} ${d} ${MONTH_EN[m - 1]} ${y}`
const longFr = (y, m, d) => `${DAY_FR[weekday(y, m, d)]} ${d} ${MONTH_FR[m - 1]} ${y}`

export function checkWhen(text, { now = new Date(), timeZone = 'America/Toronto' } = {}) {
  const words = String(text ?? '').trim()
  const today = partsIn(timeZone, now)
  const time = timeIn(words)
  if (time?.bad) {
    return fail(
      `There is no ${time.bad} on the clock. Please give a time like 3 pm or 15:00.`,
      `${time.bad} n’est pas une heure valide. Indiquez une heure comme 15 h ou 15:00.`,
    )
  }

  const date = dateIn(words)
  if (!date) {
    if (time && TODAY.test(words) && time.hour * 60 + time.minute <= today.hour * 60 + today.minute) {
      return fail('That time today has already passed. Please choose a later time or another day.', 'Cette heure est déjà passée aujourd’hui. Choisissez une heure plus tard ou un autre jour.')
    }
    return { ok: true, label: words }
  }

  const { day, month } = date
  if (month < 1 || month > 12) {
    return fail(`There is no month ${month}. Please give the date like 14 March or 14/03.`, `Il n’y a pas de mois ${month}. Indiquez la date comme 14 mars ou 14/03.`)
  }
  const nameEn = MONTH_EN[month - 1]
  const nameFr = MONTH_FR[month - 1]
  const most = month === 2 ? 29 : daysInMonth(2025, month)
  if (day < 1 || day > most) {
    const febEn = month === 2 ? ' (29 in a leap year)' : ''
    const febFr = month === 2 ? ' (29 les années bissextiles)' : ''
    return fail(
      `There is no ${day} ${nameEn}: ${nameEn} has ${month === 2 ? 28 : most} days${febEn}. Which day do you mean?`,
      `Il n’y a pas de ${day} ${nameFr} : ${nameFr} compte ${month === 2 ? 28 : most} jours${febFr}. Quel jour voulez-vous dire ?`,
    )
  }

  let year = date.year
  const todayNo = dayNumber(today.year, today.month, today.day)
  if (year == null) {
    year = today.year
    if (day <= daysInMonth(year, month) && dayNumber(year, month, day) < todayNo) year += 1
    if (day > daysInMonth(year, month) && dayNumber(year, month, 1) < todayNo) year += 1
  }
  if (day > daysInMonth(year, month)) {
    return fail(
      `There is no 29 February ${year}: ${year} is not a leap year, so February has 28 days. Which day do you mean?`,
      `Il n’y a pas de 29 février ${year} : ${year} n’est pas bissextile, février compte 28 jours. Quel jour voulez-vous dire ?`,
    )
  }

  const asked = dayNumber(year, month, day)
  if (asked < todayNo) {
    return fail(`${longEn(year, month, day)} has already passed. Please choose a future date.`, `Le ${longFr(year, month, day)} est déjà passé. Choisissez une date à venir.`)
  }
  if (asked > todayNo + 366) {
    return fail('Please choose a date within the next 12 months.', 'Choisissez une date dans les 12 prochains mois.')
  }
  if (asked === todayNo && time && time.hour * 60 + time.minute <= today.hour * 60 + today.minute) {
    return fail('That time today has already passed. Please choose a later time or another day.', 'Cette heure est déjà passée aujourd’hui. Choisissez une heure plus tard ou un autre jour.')
  }

  const actual = weekday(year, month, day)
  const named = WEEKDAYS.findIndex((re) => re.test(words.replace(DAY_MONTH, ' ').replace(MONTH_DAY, ' ')))
  if (named !== -1 && named !== actual) {
    return fail(
      `${day} ${nameEn} ${year} is a ${DAY_EN[actual]}, not a ${DAY_EN[named]}. Which do you mean: ${DAY_EN[actual]} ${day} ${nameEn}, or another ${DAY_EN[named]}?`,
      `Le ${day} ${nameFr} ${year} est un ${DAY_FR[actual]}, pas un ${DAY_FR[named]}. Lequel voulez-vous dire ?`,
    )
  }

  return { ok: true, label: `${longEn(year, month, day)}${time ? `, ${time.words}` : ''}`, labelFr: `${longFr(year, month, day)}${time ? `, ${time.words}` : ''}` }
}

const DAY_WORDS = new RegExp(`\\b(day after tomorrow|tomorrow|today|this|next|coming|on|at|in the)\\b|${WEEKDAYS.map((re) => re.source).join('|')}`, 'gi')

/**
 * checkWhen for a phone call: "Thursday at 1 pm" and "tomorrow" get their date, so the caller can
 * hear the day and the date together. Also returns weekday ('thu', or null when no day was named)
 * and minutes (since midnight, only when am or pm was said, or the hour is 13 or later).
 */
export function checkSpokenWhen(text, { now = new Date(), timeZone = 'America/Toronto' } = {}) {
  let words = String(text ?? '').trim()
  if (/\byesterday\b/i.test(words)) return fail('That day has already passed.', 'Ce jour est déjà passé.')
  let rest = ''
  if (!dateIn(words)) {
    const t = partsIn(timeZone, now)
    const named = WEEKDAYS.findIndex((re) => re.test(words))
    const ahead = /\bday after tomorrow\b/i.test(words) ? 2 : /\btomorrow\b/i.test(words) ? 1 : TODAY.test(words) ? 0 : named === -1 ? null : (named - weekday(t.year, t.month, t.day) + 7) % 7 || 7
    if (ahead === null) return { ...checkWhen(words, { now, timeZone }), weekday: null, minutes: null }
    const d = new Date(Date.UTC(t.year, t.month - 1, t.day + ahead))
    rest = words.replace(DAY_WORDS, ' ').replace(/[\s,]+/g, ' ').trim()
    words = `${d.getUTCDate()} ${MONTH_EN[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${rest}`
  }
  const out = checkWhen(words, { now, timeZone })
  if (!out.ok) return out
  const time = timeIn(words)
  return {
    ...out,
    label: time || !rest ? out.label : `${out.label}, ${rest}`, // "Thursday 24 December 2026, morning"
    weekday: out.label.slice(0, 3).toLowerCase(),
    minutes: time && (/m/i.test(time.words) || time.hour >= 13) ? time.hour * 60 + time.minute : null,
  }
}
