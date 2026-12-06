// Shared enums. Stored values are lowercase codes; labels are what people see.

export const ROLES = Object.freeze(['visitor', 'staff', 'admin'])
export const USER_ROLES = Object.freeze(['staff', 'admin'])
export const USER_STATUSES = Object.freeze(['active', 'suspended'])

export const LEAD_STATUSES = Object.freeze(['new', 'assigned', 'follow_up_due', 'booked', 'closed'])
export const LEAD_STATUS_LABELS = Object.freeze({
  new: 'New',
  assigned: 'Assigned',
  follow_up_due: 'Follow-up due',
  booked: 'Booked',
  closed: 'Closed',
})
/** Statuses that need no due date and are never overdue. */
export const DONE_STATUSES = Object.freeze(['booked', 'closed'])

export const LEAD_CHANNELS = Object.freeze(['phone', 'web_form', 'chat', 'manual', 'whatsapp'])
export const LEAD_CHANNEL_LABELS = Object.freeze({
  phone: 'Phone',
  web_form: 'Web form',
  chat: 'Chat',
  manual: 'Manual',
  whatsapp: 'WhatsApp',
})
/**
 * Where a lead entered by staff came from. WhatsApp leads are logged by hand from the client's
 * WhatsApp Business app (handoff page 3: assisted correspondence, no WhatsApp integration).
 */
export const MANUAL_LEAD_SOURCES = Object.freeze(['manual', 'whatsapp'])

export const CHANNEL_KINDS = Object.freeze(['voice', 'web_chat', 'form'])
export const CHANNEL_STATES = Object.freeze(['on', 'off', 'fallback'])

export const TENANT_STATUSES = Object.freeze(['active', 'suspended', 'cancelled'])
export const TENANT_ACTIONS = Object.freeze(['activate', 'suspend', 'cancel'])

export const USAGE_KINDS = Object.freeze(['voice_minutes', 'chat_session', 'ai_reply'])
export const ACTIVITY_LEVELS = Object.freeze(['info', 'warning', 'error'])

export const PAGE_SIZE = 25
export const MAX_PAGE_SIZE = 100
export const MAX_FAQS = 25
export const CHAT_REPLIES_PER_SESSION = 10
export const USAGE_WARN_RATIO = 0.8
