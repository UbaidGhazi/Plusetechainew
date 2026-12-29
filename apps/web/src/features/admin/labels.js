import { APP_SCREEN_LABELS, CHANGE_REQUEST_KIND_LABELS, INVOICE_STATUS_LABELS, ROLE_LABELS, planByCode } from '@pulse/shared'
import { describeActivity } from '../leads/labels.js'

export const CHANNEL_KIND_LABELS = { voice: 'Voice', web_chat: 'Web chat', form: 'Web form', whatsapp: 'WhatsApp' }
/** The WhatsApp gateway's link, in words. Null: never linked yet. */
export const LINK_STATUS_LABELS = { connected: 'Linked', reconnecting: 'Reconnecting', needs_relink: 'Needs linking again' }
export const LINK_STATUS_CLASSES = { connected: 'bg-mint text-booked-ink', reconnecting: 'bg-due-bg text-due-ink', needs_relink: 'bg-danger-bg text-danger' }
export const CHANNEL_STATE_LABELS = { on: 'On', off: 'Off', fallback: 'Fallback' }
export const CHANNEL_STATE_HELP = {
  on: 'AI answers on this channel.',
  fallback: 'Calls and chats go to the fallback destination instead of AI.',
  off: 'This channel takes nothing in. Other channels and existing leads are not affected.',
}
export const TENANT_STATUS_LABELS = { active: 'Active', suspended: 'Suspended', cancelled: 'Cancelled', onboarding: 'Setting up' }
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
  onboarding: 'bg-blue-tint text-blue-ink',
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

const USAGE_KIND = { voice_minutes: 'voice minutes', chat_session: 'chat sessions', wa_conversation: 'WhatsApp conversations' }
const FALLBACK_REASONS = {
  provider_timeout: 'provider timed out',
  provider_failure: 'provider failed',
  ai_service_failure: 'AI service failed',
  time_reserved_used: 'call reached its time limit',
}

/** One readable line for any activity log entry (lead history lines come from the lead labels). */
const TRANSFER_RESULTS = {
  'no-answer': 'nobody picked up',
  busy: 'the line was busy',
  completed: 'it was picked up, but nobody pressed 1 (or it was voicemail)',
}

export function describeAdminActivity(entry) {
  const d = entry.details ?? {}
  switch (entry.action) {
    case 'plan_request.created':
      return `Plan request ${d.ref} for ${planName(d.planCode)}`
    case 'plan_request.approved':
      return `Plan request ${d.ref} approved`
    case 'plan_request.rejected':
      return `Plan request ${d.ref} not approved`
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
    case 'call.transfer_answered':
      return 'Phone transfer connected: a person pressed 1'
    case 'call.transfer_unanswered':
      return `Phone transfer not taken: ${TRANSFER_RESULTS[d.result] ?? 'the call did not connect'}. The caller went back to the AI`
    case 'channel.whatsapp_added':
      return `WhatsApp number ending ${d.numberEnding} added${d.monthlyLimit != null ? ` (${d.monthlyLimit} conversations a month)` : ''}`
    case 'whatsapp.needs_relink':
      return 'WhatsApp link lost: the number needs linking again'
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
    case 'business.updated':
      return 'Hours or time zone changed by the owner'
    case 'change_request.created':
      return `Request sent: ${CHANGE_REQUEST_KIND_LABELS[d.kind]?.toLowerCase() ?? d.kind}`
    case 'team.invited':
      return 'Staff member invited'
    case 'team.removed':
      return 'Staff member removed'
    case 'subscription.plan_changed':
      return `Plan changed from ${planName(d.from)} to ${planName(d.to)}`
    case 'subscription.screens_changed': {
      const names = (list) => (list ?? []).map((s) => APP_SCREEN_LABELS[s] ?? s).join(', ')
      const parts = [d.closed?.length ? `closed ${names(d.closed)}` : '', d.opened?.length ? `opened ${names(d.opened)}` : ''].filter(Boolean)
      return `Dashboard screens changed: ${parts.join('; ') || 'no change'}`
    }
    case 'billing.updated':
      return `Billing status: setup fee ${d.setupFeeReceived ? 'received' : 'not received'}, invoice ${INVOICE_STATUS_LABELS[d.invoiceStatus]?.toLowerCase() ?? d.invoiceStatus}`
    case 'plan_request.paid':
      return `Plan request paid by card${d.ref ? `: ${d.ref}` : ''}`
    case 'plan_email.failed':
      return `Email ${d.kind === 'team' ? 'to the team' : 'to the customer'} about ${d.ref} could not be sent`
    case 'billing.card_stopped':
      return 'Card payments ended in Stripe: invoice this account by hand or cancel it'
    case 'billing.card_duplicate':
      return 'Paid twice: this account has a second card subscription. Refund and cancel one in Stripe'
    case 'change_request.approved':
      return `Request approved: ${CHANGE_REQUEST_KIND_LABELS[d.kind]?.toLowerCase() ?? d.kind}`
    case 'change_request.rejected':
      return `Request declined: ${CHANGE_REQUEST_KIND_LABELS[d.kind]?.toLowerCase() ?? d.kind}`
    case 'business.created':
      return `Business added on ${planName(d.planCode)}`
    case 'business.cancelled':
      return 'Business cancelled; its channels were turned off'
    case 'plan.version_created':
      return `New price version for ${planName(d.code)}: ${d.version}`
    case 'user.created':
      return `${ROLE_LABELS[d.role] ?? d.role} account created`
    case 'user.role_changed':
      return `Role changed from ${ROLE_LABELS[d.from] ?? d.from} to ${ROLE_LABELS[d.to] ?? d.to}`
    case 'user.suspended':
      return 'User suspended'
    case 'user.activated':
      return 'User reactivated'
    case 'user.mfa_reset':
      return 'Two-step sign-in reset by an admin'
    case 'user.mfa_enabled':
      return 'Two-step sign-in turned on'
    default:
      return describeActivity(entry)
  }
}
