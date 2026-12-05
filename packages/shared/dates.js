import { DONE_STATUSES } from './constants.js'

// Dates are plain 'YYYY-MM-DD' strings (calendar days, no time zone) unless noted.

/** Today's calendar date in an IANA time zone, e.g. todayIn('America/Toronto') -> '2026-12-06'. */
export function todayIn(timeZone, now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

export function isValidTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone })
    return true
  } catch {
    return false
  }
}

export function addDays(date, days) {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** The next Monday-Friday date after `date` (public holidays are not considered). */
export function nextBusinessDay(date) {
  let d = addDays(date, 1)
  while ([0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay())) d = addDays(d, 1)
  return d
}

function ymd(y, m, d) {
  return new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10)
}

/**
 * Billing cycle containing `date`. Cycles start on `billingDay` (1-28) each month and end the
 * day before the next start. Usage never rolls over: each cycle is counted on its own.
 * Returns { start, end } as inclusive 'YYYY-MM-DD' dates.
 */
export function cycleFor(date, billingDay) {
  const [y, m, d] = date.split('-').map(Number)
  const startMonth = d >= billingDay ? m - 1 : m - 2 // 0-based month index
  const start = ymd(y, startMonth, billingDay)
  const end = ymd(y, startMonth + 1, billingDay - 1)
  return { start, end }
}

/** The cycle before the one containing `date`. */
export function previousCycle(date, billingDay) {
  const { start } = cycleFor(date, billingDay)
  return cycleFor(addDays(start, -1), billingDay)
}

/** Overdue: due date has passed (in the business's time zone) and status is not Booked or Closed. */
export function isOverdue({ status, dueDate }, today) {
  return Boolean(dueDate) && !DONE_STATUSES.includes(status) && dueDate < today
}
