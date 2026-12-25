import { hoursInWords } from '@pulse/shared'

// The team's hours, for all three of Deskavo's agents (phone, website chat, WhatsApp).

/** Deskavo's team hours when the business has none set: Monday to Friday, 9 am to 6 pm. */
export const DEFAULT_HOURS = Object.freeze(
  Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri'].map((d) => [d, { open: '09:00', close: '18:00' }])),
)
export const hoursOrDefault = (hours) => (hours && Object.keys(hours).length ? hours : DEFAULT_HOURS)

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const DAY_NAMES = { sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' }
const DAY_NAMES_FR = { sun: 'dimanche', mon: 'lundi', tue: 'mardi', wed: 'mercredi', thu: 'jeudi', fri: 'vendredi', sat: 'samedi' }

function localParts(timeZone, now) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  )
  return { day: parts.weekday.toLowerCase().slice(0, 3), minutes: Number(parts.hour) * 60 + Number(parts.minute) }
}
const toMinutes = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}
const clockWords = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number)
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`
}
const clockFr = (hhmm) => `${Number(hhmm.slice(0, 2))} h${hhmm.slice(3, 5) === '00' ? '' : ` ${hhmm.slice(3, 5)}`}`

/** Whether the team is open now, and when it next opens ("tomorrow at 9 am", "Monday at 9 am"). */
export function openState(hours, timeZone, now = new Date()) {
  const h = hoursOrDefault(hours)
  const { day, minutes } = localParts(timeZone, now)
  const today = h[day]
  if (today && minutes >= toMinutes(today.open) && minutes < toMinutes(today.close)) return { open: true, closesAt: clockWords(today.close) }
  if (today && minutes < toMinutes(today.open)) return { open: false, nextOpen: `today at ${clockWords(today.open)}` }
  const start = DAYS.indexOf(day)
  for (let i = 1; i <= 7; i++) {
    const d = DAYS[(start + i) % 7]
    if (h[d]) return { open: false, nextOpen: `${i === 1 ? 'tomorrow' : DAY_NAMES[d]} at ${clockWords(h[d].open)}` }
  }
  return { open: false, nextOpen: null }
}

/** The week in French: "lundi à vendredi, 9 h à 18 h". */
function hoursInFrench(hours) {
  const groups = []
  for (const d of [...DAYS.slice(1), DAYS[0]]) {
    const key = hours[d] ? `${clockFr(hours[d].open)} à ${clockFr(hours[d].close)}` : null
    if (key && groups.at(-1)?.key === key) groups.at(-1).end = d
    else groups.push({ key, start: d, end: d })
  }
  return groups.filter((g) => g.key).map((g) => `${DAY_NAMES_FR[g.start]}${g.end === g.start ? '' : ` à ${DAY_NAMES_FR[g.end]}`}, ${g.key}`).join(' ; ')
}

/** Why the team cannot do a demo then ({ en, fr }), or null. weekday and minutes: checkSpokenWhen (@pulse/shared). */
export function closedThen({ weekday, minutes }, hours) {
  const h = hoursOrDefault(hours)
  if (!weekday || (h[weekday] && (minutes === null || (minutes >= toMinutes(h[weekday].open) && minutes < toMinutes(h[weekday].close))))) return null
  return { en: `The team is closed then. It is open ${hoursInWords(h)}.`, fr: `L’équipe est fermée à ce moment-là. Elle est ouverte : ${hoursInFrench(h)}.` }
}

// "What are your hours?", "Are you open now?". Not "Can it answer calls after hours?", which is about the product.
const HOURS_QUESTION = /\b(what|which|when)\b.{0,20}\b(your|team|office|opening|business)\b.{0,15}\bhours\b|^\W*(your |the )?(opening|office|business|team) hours\W*$|\bare you (guys |still |currently )?(open|closed)\b|\bis (the |your )?(team|office|anyone|someone) (open|closed|available|there|around)\b|\bwhen (do|are) you (open|close|closed|available)\b|\bwhat time do you (open|close)\b|\b(heures? d'ouverture|vos (horaires|heures)|[êe]tes-vous ouverts?|quand (ouvrez|fermez)-vous)/i
export const asksHours = (text) => {
  const t = text.replace(/[’‘]/g, "'")
  return HOURS_QUESTION.test(t) && !/\b(after|outside|during|open source|en dehors)\b/i.test(t)
}

/** The answer to that question, in both languages. */
export function hoursAnswer(hours, timeZone, now = new Date()) {
  const h = hoursOrDefault(hours)
  const s = openState(h, timeZone, now)
  const zone = timeZone.split('/').at(-1).replace(/_/g, ' ')
  return {
    en: `The Deskavo team is ${s.open ? `open now, until ${s.closesAt}` : `closed right now${s.nextOpen ? ` and opens ${s.nextOpen}` : ''}`}. Our hours are ${hoursInWords(h)} (${zone} time). You can leave a request here at any time.`,
    fr: `L’équipe Deskavo est ${s.open ? 'ouverte' : 'fermée'} en ce moment. Nos heures : ${hoursInFrench(h)} (heure de ${zone}). Vous pouvez laisser une demande ici à tout moment.`,
  }
}
