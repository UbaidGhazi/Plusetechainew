// Shared enums. Stored values are lowercase codes; labels are what people see.

// admin: Pulse Tech AI admins (/admin). lead_staff: Pulse staff working Pulse's own leads (/leads).
// owner and business_staff: a subscriber's people (/app). Visitors are not signed in.
export const ROLES = Object.freeze(['visitor', 'admin', 'lead_staff', 'owner', 'business_staff'])
export const USER_ROLES = Object.freeze(['admin', 'lead_staff', 'owner', 'business_staff'])
export const ROLE_LABELS = Object.freeze({
  admin: 'Admin',
  lead_staff: 'Lead staff',
  owner: 'Business owner',
  business_staff: 'Business staff',
})
/** Each signed-in role has one home. The server picks it; the web app only follows it. */
export const ROLE_HOMES = Object.freeze({ admin: '/admin', lead_staff: '/leads', owner: '/app', business_staff: '/app' })
/** Roles that must pass MFA to sign in. Owners are offered it; business staff may add it. */
export const MFA_REQUIRED_ROLES = Object.freeze(['admin', 'lead_staff'])
/** Roles that belong to a subscriber and work in /app. */
export const SUBSCRIBER_ROLES = Object.freeze(['owner', 'business_staff'])
export const USER_STATUSES = Object.freeze(['active', 'suspended', 'removed'])

export const LEAD_STATUSES = Object.freeze(['new', 'assigned', 'in_progress', 'follow_up_due', 'booked', 'closed'])
export const LEAD_STATUS_LABELS = Object.freeze({
  new: 'New',
  assigned: 'Assigned',
  in_progress: 'In progress',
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

export const CHANNEL_KINDS = Object.freeze(['voice', 'web_chat', 'form', 'whatsapp'])
export const CHANNEL_STATES = Object.freeze(['on', 'off', 'fallback'])

// onboarding: approved from a plan request, the owner is setting up; nothing is live yet (step 6).
export const TENANT_STATUSES = Object.freeze(['active', 'suspended', 'cancelled', 'onboarding'])
export const TENANT_ACTIONS = Object.freeze(['activate', 'suspend', 'cancel'])

export const USAGE_KINDS = Object.freeze(['voice_minutes', 'chat_session', 'ai_reply', 'wa_conversation'])
export const ACTIVITY_LEVELS = Object.freeze(['info', 'warning', 'error'])

export const PAGE_SIZE = 25
export const MAX_PAGE_SIZE = 100
export const MAX_FAQS = 25
export const CHAT_REPLIES_PER_SESSION = 10
export const USAGE_WARN_RATIO = 0.8

/** What a subscriber can ask Pulse for. Nothing changes until an admin approves. */
export const CHANGE_REQUEST_KINDS = Object.freeze(['new_business', 'routing', 'faqs', 'plan_change', 'cancellation', 'activation'])
export const CHANGE_REQUEST_KIND_LABELS = Object.freeze({
  new_business: 'New business or location',
  routing: 'Routing change',
  faqs: 'FAQ changes',
  plan_change: 'Plan change',
  cancellation: 'Cancellation',
  activation: 'Activation',
})

/** A visitor's plan request from /signup (step 6). No account exists until an admin approves it. */
export const PLAN_REQUEST_STATUSES = Object.freeze(['pending', 'approved', 'rejected'])
export const PLAN_REQUEST_STATUS_LABELS = Object.freeze({ pending: 'Waiting for review', approved: 'Approved', rejected: 'Not approved' })
export const CHANGE_REQUEST_STATUSES = Object.freeze(['pending', 'approved', 'rejected', 'withdrawn'])
export const CHANGE_REQUEST_STATUS_LABELS = Object.freeze({
  pending: 'Waiting for Deskavo',
  approved: 'Approved',
  rejected: 'Not approved',
  withdrawn: 'Withdrawn',
})

/** Manual invoices only: no card form, no automatic charges, no overage. */
export const INVOICE_STATUSES = Object.freeze(['not_sent', 'sent', 'paid', 'overdue'])
export const INVOICE_STATUS_LABELS = Object.freeze({ not_sent: 'Not sent yet', sent: 'Sent', paid: 'Paid', overdue: 'Overdue' })
