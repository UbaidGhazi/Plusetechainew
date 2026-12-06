import { planByCode } from '@pulse/shared'
import { describeActivity } from '../leads/labels.js'

export const CHANNEL_KIND_LABELS = { voice: 'Voice', web_chat: 'Web chat', form: 'Web form' }
export const CHANNEL_STATE_LABELS = { on: 'On', off: 'Off', fallback: 'Fallback' }
export const CHANNEL_STATE_HELP = {
  on: 'AI answers on this channel.',
  fallback: 'Calls and chats go to the fallback destination instead of AI.',
  off: 'This channel takes nothing in. Other channels and existing leads are not affected.',
}
export const TENANT_STATUS_LABELS = { active: 'Active', suspended: 'Suspended', cancelled: 'Cancelled' }
export const LEVEL_LABELS = { info: 'Info', warning: 'Warning', error: 'Error' }
export const LEVEL_CLASSES = {
  info: 'bg-soft-2 text-text-2',
  warning: 'bg-due-bg text-due-ink',
  error: 'bg-danger-bg text-danger',
}
export const STATE_CLASSES = {
  on: 'bg-mint text-booked-ink',
  fallback: 'bg-due-bg text-due-ink',
  off: 'bg-soft-2 text-text-2',
}
export const TENANT_STATUS_CLASSES = {
  active: 'bg-mint text-booked-ink',
  suspended: 'bg-due-bg text-due-ink',
  cancelled: 'bg-soft-2 text-text-2',
}

export const planName = (code) => planByCode(code)?.name ?? code

export const TIME_ZONES = [
  'America/St_Johns',
  'America/Halifax',
  'America/Toronto',
  'America/Winnipeg',
  'America/Regina',
  'America/Edmonton',
  'America/Vancouver',
]

/** 'America/St_Johns' -> 'St Johns' */
export const zoneLabel = (tz) => tz.replace('America/', '').replace('_', ' ')

const USAGE_KIND = { voice_minutes: 'voice minutes', chat_session: 'chat sessions' }
const FALLBACK_REASONS = {
  provider_timeout: 'provider timed out',
  provider_failure: 'provider failed',
  ai_service_failure: 'AI service failed',
  time_reserved_used: 'call reached its time limit',
}

/** One readable line for any activity log entry (lead history lines come from the lead labels). */
export function describeAdminActivity(entry) {
  const d = entry.details ?? {}
  switch (entry.action) {
    case 'tenant.created':
      return `Account created on ${planName(d.planCode)}`
    case 'tenant.activated':
      return 'Account activated'
    case 'tenant.suspended':
      return `Account suspended${d.reason ? `: ${d.reason}` : ''}`
    case 'tenant.cancelled':
      return `Account cancelled${d.reason ? `: ${d.reason}` : ''}`
    case 'business.profile_changed':
      return 'Business profile changed'
    case 'routing.changed':
      return 'Callback inbox and fallback destination changed'
    case 'faq.published':
      return `FAQ version ${d.version} published (${d.items} answers)`
    case 'channel.state_changed':
      return `${CHANNEL_KIND_LABELS[d.kind] ?? d.kind} turned ${CHANNEL_STATE_LABELS[d.to]?.toLowerCase() ?? d.to}`
    case 'usage.warning':
      return `${d.used} of ${d.limit} ${USAGE_KIND[d.kind] ?? d.kind} used`
    case 'usage.cap_reached':
      return `Monthly cap reached: ${d.limit} ${USAGE_KIND[d.kind] ?? d.kind}; callers and visitors get the fallback`
    case 'voice.fallback':
      return `${d.incident ? 'Incident: ' : ''}call sent to voicemail (${FALLBACK_REASONS[d.reason] ?? d.reason})`
    case 'chat.fallback':
      return 'Chat service failed; visitor shown the contact form'
    case 'voice.usage_mismatch':
      return `Call length differs: Pulse ${d.pulseSeconds} s, provider ${d.providerSeconds} s`
    case 'voice.event_retried':
      return `Phone event delivered on attempt ${d.attempt}`
    default:
      return describeActivity(entry)
  }
}
