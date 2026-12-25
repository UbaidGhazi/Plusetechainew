import { LEAD_CHANNEL_LABELS, LEAD_STATUS_LABELS } from '@pulse/shared'

export { LEAD_CHANNEL_LABELS, LEAD_STATUS_LABELS }

/** "2026-12-07" -> "Mon, Dec 7" (dates are calendar dates: no time zone shift). */
export function formatDate(date) {
  if (!date) return '—'
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

/** When a lead is due, in the table: Today, Yesterday, Tomorrow or the date; Done once it is booked or closed. */
export function formatDue(lead, now = new Date()) {
  if (['booked', 'closed'].includes(lead.status)) return 'Done'
  if (!lead.dueDate) return '—'
  const [y, m, d] = lead.dueDate.split('-').map(Number)
  const days = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86_400_000)
  return { '-1': 'Yesterday', 0: 'Today', 1: 'Tomorrow' }[days] ?? formatDate(lead.dueDate)
}

export function formatDateTime(iso) {
  return new Date(iso).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

const FIELD_LABELS = { nextAction: 'next action', dueDate: 'due date', name: 'contact name', email: 'email', phone: 'phone', request: 'request' }

const WHATSAPP_HANDOFF = {
  handoff: 'WhatsApp question for the team (not in the approved answers)',
  booking: 'WhatsApp booking request: confirm a time',
  person: 'WhatsApp customer asked for a person',
  limit: 'WhatsApp customer waiting (assistant limit reached)',
}

/** One readable line per history entry. Corrections name the fields, never the values. */
export function describeActivity(entry) {
  const d = entry.details ?? {}
  switch (entry.action) {
    case 'lead.created':
      return `Lead created from ${LEAD_CHANNEL_LABELS[d.channel]?.toLowerCase() ?? 'an unknown channel'}`
    case 'lead.called_again':
      return { chat: 'The customer wrote again in the website chat', whatsapp: 'The customer wrote on WhatsApp' }[d.channel] ?? 'The customer called again'
    case 'lead.assigned':
      return d.ownerName ? `Assigned to ${d.ownerName}` : 'Owner removed'
    case 'lead.status_changed':
      return `Status changed from ${LEAD_STATUS_LABELS[d.from] ?? d.from} to ${LEAD_STATUS_LABELS[d.to] ?? d.to}`
    case 'lead.corrected':
      return `Corrected ${(d.fields ?? []).map((f) => FIELD_LABELS[f] ?? f).join(', ')}`
    case 'lead.updated': {
      const field = FIELD_LABELS[d.field] ?? d.field
      const show = (v) => (d.field === 'dueDate' ? formatDate(v) : v || 'none')
      return `Changed ${field} from ${show(d.from)} to ${show(d.to)}`
    }
    case 'whatsapp.lead_updated':
      return `Updated from WhatsApp: ${(d.fields ?? []).map((f) => FIELD_LABELS[f] ?? f).join(', ')}`
    case 'whatsapp.handoff':
      return WHATSAPP_HANDOFF[d.reason] ?? 'WhatsApp customer is waiting for the team'
    case 'whatsapp.staff_replied':
      return `Staff replied on WhatsApp; the assistant is paused for ${d.minutes ?? 60} minutes`
    case 'notification.sent':
      return 'Owner notified'
    case 'notification.failed':
      return d.willRetry ? 'Owner alert failed; it will be retried' : 'Owner alert could not be delivered'
    case 'notification.retried':
      return 'Owner alert delivered on retry'
    default:
      return entry.action
  }
}
