import { z } from 'zod'
import { APP_SCREENS } from './access.js'
import {
  ACTIVITY_LEVELS,
  CHANNEL_KINDS,
  CHANNEL_STATES,
  DONE_STATUSES,
  LEAD_CHANNELS,
  LEAD_STATUSES,
  MANUAL_LEAD_SOURCES,
  MAX_FAQS,
  MAX_PAGE_SIZE,
  PAGE_SIZE,
  TENANT_ACTIONS,
  TENANT_STATUSES,
  USER_ROLES,
  USAGE_KINDS,
  INVOICE_STATUSES,
} from './constants.js'
import { GROWTH_OFFERS, PLAN_CODES, PLANS } from './plans.js'
import { isValidTimeZone } from './dates.js'

// Shared by the web forms and the API. Messages are written for the people filling in the form.

// ---------- building blocks ----------

/** Treat '' (an empty form field) as "not given". */
const blankToUndefined = (schema) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), schema.optional())

const id = z.uuid()
const date = z.iso.date() // 'YYYY-MM-DD'
const timestamp = z.iso.datetime({ offset: true })
const PHONE_RE = /^\+?[0-9().\s-]{7,20}$/

export const leadStatusSchema = z.enum(LEAD_STATUSES)
export const leadChannelSchema = z.enum(LEAD_CHANNELS)
export const channelKindSchema = z.enum(CHANNEL_KINDS)
export const channelStateSchema = z.enum(CHANNEL_STATES)
export const userRoleSchema = z.enum(USER_ROLES)

const contactName = z.string().trim().min(2, 'Enter your name.').max(100, 'Enter your name.')
const contactEmail = blankToUndefined(
  z.string().trim().toLowerCase().max(254, 'Enter an email or phone number.').pipe(z.email('Enter an email or phone number.')),
)
const contactPhone = blankToUndefined(
  z.string().trim().min(7, 'Enter a valid phone number.').max(20, 'Enter a valid phone number.').regex(PHONE_RE, 'Enter a valid phone number.'),
)

/** Spec 9/13: one of email or phone is required. Runs even when other fields are invalid
 *  (when: () => true), so the person sees every problem at once. */
const given = (v) => typeof v === 'string' && v.trim() !== ''
const requireEmailOrPhone = [
  (value) => given(value?.email) || given(value?.phone),
  { message: 'Enter an email or phone number.', path: ['email'], when: () => true },
]

// ---------- inquiry form (spec 9) ----------

const inquiryFields = z.object({
  name: contactName,
  email: contactEmail,
  phone: contactPhone,
  businessName: blankToUndefined(z.string().trim().max(120, 'Keep it under 120 characters.')),
  package: blankToUndefined(z.enum([...PLAN_CODES, ...GROWTH_OFFERS.map((o) => o.code)], 'Choose a listed package.')),
  request: z.string().trim().min(1, 'Tell us what you need.').max(1000, 'Keep it under 1,000 characters.'),
  consent: z.literal(true, 'Tick the box so we can contact you.'),
  // Spam trap: hidden field that people never fill in. Checked with isSpamTrapFilled, never shown.
  website: z.string().optional(),
})

export const inquiryFormSchema = inquiryFields.refine(...requireEmailOrPhone)

/** What a complaint can be about (/complaint). */
export const COMPLAINT_TOPICS = ['Billing', 'An assistant', 'Support', 'My data', 'Something else']
export const COMPLAINT_NEXT_ACTION = 'Reply to complaint'

/** The complaint form: the inquiry form with a topic instead of a package. Kept under 800 characters
 *  so the topic and business name still fit in the lead's 1,000. */
export const complaintFormSchema = inquiryFields
  .omit({ package: true })
  .extend({
    complaintTopic: z.enum(COMPLAINT_TOPICS, 'Choose what it is about.'),
    request: z.string().trim().min(1, 'Tell us what happened.').max(800, 'Keep it under 800 characters.'),
  })
  .refine(...requireEmailOrPhone)

/** What the browser sends to POST /api/inquiries: the form plus one idempotency key per submission. */
export const inquiryRequestSchema = inquiryFormSchema.and(
  z.object({
    idempotencyKey: id,
    // Set by the chat widget's contact form: the lead goes to that channel's business as a chat lead.
    siteKey: z.string().min(8).max(64).optional(),
    // Set by the complaint form: the lead is marked as a complaint.
    complaintTopic: z.enum(COMPLAINT_TOPICS).optional(),
  }),
)

/** The request text stored on the lead, the same in the API and the mock API. */
export function inquiryText({ request, businessName, complaintTopic }) {
  const text = complaintTopic ? `Complaint (${complaintTopic}): ${request}` : request
  return (businessName ? `${text}\n\nBusiness: ${businessName}` : text).slice(0, 1000)
}

/** The chat widget's contact form (spec 10): name, email or phone, request, consent. */
export const chatContactSchema = z
  .object({
    name: contactName,
    email: contactEmail,
    phone: contactPhone,
    request: z.string().trim().min(1, 'Tell us what you need.').max(1000, 'Keep it under 1,000 characters.'),
    consent: z.literal(true, 'Tick the box so we can contact you.'),
  })
  .refine(...requireEmailOrPhone)

// ---------- plan request (/signup, step 6) ----------

const LIVE_PLAN_CODES = PLANS.filter((p) => !p.comingSoon).map((p) => p.code)

/** What a visitor fills in at /signup. No account is made from it until an admin approves. */
export const planRequestFormSchema = z.object({
  planCode: z.enum(LIVE_PLAN_CODES, 'Choose one of the plans available now.'),
  name: contactName,
  email: z.string().trim().toLowerCase().max(254, 'Enter your work email.').pipe(z.email('Enter your work email.')),
  phone: contactPhone,
  businessName: z.string().trim().min(1, 'Enter your business name.').max(120, 'Keep it under 120 characters.'),
  timeZone: z.string().refine(isValidTimeZone, 'Choose your time zone.'),
  note: blankToUndefined(z.string().trim().max(1000, 'Keep it under 1,000 characters.')),
  consent: z.literal(true, 'Tick the box so we can contact you.'),
  website: z.string().optional(), // spam trap
})

export const planRequestSchema = planRequestFormSchema.and(z.object({ idempotencyKey: id }))
export const planRequestResponseSchema = z.object({ reference: z.string() })

export const isSpamTrapFilled = (body) => typeof body?.website === 'string' && body.website.trim() !== ''

export const inquiryResponseSchema = z.object({ leadId: id, reference: z.string() })

// ---------- leads (spec 11, 13) ----------

export const contactSchema = z.object({
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
})

export const leadSchema = z.object({
  id,
  ref: z.string(),
  businessId: id,
  businessName: z.string(),
  channel: leadChannelSchema,
  contact: contactSchema,
  request: z.string(),
  ownerId: id.nullable(),
  ownerName: z.string().nullable(),
  status: leadStatusSchema,
  nextAction: z.string().nullable(),
  dueDate: date.nullable(),
  overdue: z.boolean(),
  createdAt: timestamp,
  updatedAt: timestamp,
  version: z.number().int().positive(),
})

export const leadListResponseSchema = z.object({
  items: z.array(leadSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
  counts: z.object({
    new: z.number(),
    followUpDue: z.number(),
    overdue: z.number(),
    booked: z.number(),
    inProgress: z.number(),
    open: z.number(),
    done: z.number(),
  }),
})

const booleanParam = z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean())

/** GET /api/leads query string. Overdue leads always sort first. */
export const leadListQuerySchema = z.object({
  tab: z.enum(['all', 'open', 'overdue', 'done', 'mine']).default('all'), // open: not booked or closed
  status: blankToUndefined(leadStatusSchema),
  owner: blankToUndefined(z.union([z.literal('me'), z.literal('none'), id])),
  channel: blankToUndefined(leadChannelSchema),
  overdue: blankToUndefined(booleanParam),
  businessId: blankToUndefined(id), // checked against the user's memberships
  q: blankToUndefined(z.string().trim().max(100)),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(PAGE_SIZE),
})

const nextAction = z.string().trim().max(200, 'Keep the next action under 200 characters.')

/** PATCH /api/leads/:id. `version` is the version the editor loaded; a mismatch returns 409. */
export const leadPatchSchema = z
  .object({
    version: z.number().int().positive(),
    ownerId: id.nullable().optional(),
    status: leadStatusSchema.optional(),
    nextAction: nextAction.nullable().optional(),
    dueDate: date.nullable().optional(),
    contact: z
      .object({ name: contactName.optional(), email: contactEmail.nullable(), phone: contactPhone.nullable() })
      .partial()
      .optional(),
    request: z.string().trim().min(1, 'Tell us what you need.').max(1000).optional(),
  })
  .refine((v) => Object.keys(v).some((k) => k !== 'version'), 'Change at least one field.')

/** Rule checked on the merged lead (current values + patch): due date unless Booked or Closed. */
export function dueDateProblem({ status, dueDate }) {
  return !dueDate && !DONE_STATUSES.includes(status) ? 'Set a due date unless the lead is Booked or Closed.' : null
}

/** POST /api/leads: a lead entered by staff. businessId must be one of the user's businesses. */
export const manualLeadSchema = z
  .object({
    businessId: id,
    source: z.enum(MANUAL_LEAD_SOURCES).default('manual'),
    name: contactName,
    email: contactEmail,
    phone: contactPhone,
    request: z.string().trim().min(1, 'Tell us what you need.').max(1000, 'Keep it under 1,000 characters.'),
    ownerId: id.nullable().optional(),
    status: leadStatusSchema.default('new'),
    nextAction: blankToUndefined(nextAction),
    dueDate: blankToUndefined(date),
  })
  .refine(...requireEmailOrPhone)
  .superRefine((v, ctx) => {
    const problem = dueDateProblem(v)
    if (problem) ctx.addIssue({ code: 'custom', path: ['dueDate'], message: problem })
  })

export const noteCreateSchema = z.object({
  body: z.string().trim().min(1, 'Write a note first.').max(2000, 'Keep notes under 2,000 characters.'),
})

export const noteSchema = z.object({
  id,
  leadId: id,
  author: z.object({ id, name: z.string() }).nullable(),
  body: z.string(),
  createdAt: timestamp,
})

export const activityEntrySchema = z.object({
  id: z.number().int(),
  action: z.string(),
  level: z.enum(ACTIVITY_LEVELS),
  actor: z.object({ id, name: z.string() }).nullable(),
  tenantId: id.nullable(),
  businessId: id.nullable(),
  entityType: z.string().nullable(),
  entityId: id.nullable(),
  details: z.record(z.string(), z.unknown()),
  createdAt: timestamp,
})

// ---------- auth (spec 11) ----------

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter your email address.')),
  password: z.string().min(1, 'Enter your password.'),
  // The sign-in tab used. Each accepts only its own roles (SIGN_IN_PORTALS); none given: any role.
  portal: z.enum(['business', 'lead', 'admin']).optional(),
})
/** Which roles each sign-in tab lets in. Deskavo's admin panel is for admins only. */
export const SIGN_IN_PORTALS = Object.freeze({
  business: Object.freeze(['owner', 'business_staff']),
  lead: Object.freeze(['lead_staff']),
  admin: Object.freeze(['admin']),
})
export const mfaSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code.') })
export const resetRequestSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter your email address.')),
})

export const meSchema = z.object({
  user: z.object({ id, name: z.string(), email: z.string(), role: userRoleSchema }),
  home: z.enum(['/admin', '/leads', '/app']),
  tenant: z.object({ id, name: z.string(), status: z.enum(TENANT_STATUSES) }).nullable(),
  businesses: z.array(
    z.object({ id, name: z.string(), timeZone: z.string(), planCode: z.string().nullable(), screens: z.array(z.enum(APP_SCREENS)) }),
  ),
  /** /app screens across the person's businesses (empty for admin and lead staff). */
  screens: z.array(z.enum(APP_SCREENS)),
})

// ---------- tenants, businesses, channels (spec 12) ----------

const cents = z.number().int().min(0)
const timeZone = z.string().refine(isValidTimeZone, 'Choose a valid time zone.')
const allowances = z.object({
  voiceMinutes: z.number().int().min(0).optional(),
  chatSessions: z.number().int().min(0).optional(),
})

export const tenantCreateSchema = z.object({
  name: z.string().trim().min(1, 'Enter the account name.').max(120),
  planCode: z.enum(PLAN_CODES, 'Choose a listed package.'),
  planVersion: z.string().min(1),
  setupFeeCents: cents,
  monthlyRateCents: cents,
  allowances,
  privateException: z.boolean().default(false),
  activationDate: date,
  billingDay: z.number().int().min(1).max(28).default(1),
  businesses: z
    .array(z.object({ name: z.string().trim().min(1).max(120), timeZone }))
    .min(1, 'Add at least one business.')
    .max(10),
})

export const tenantStatusChangeSchema = z.object({
  action: z.enum(TENANT_ACTIONS),
  reason: z.string().trim().max(500).optional(),
})

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time, e.g. 09:00.')
const dayHours = z.union([z.null(), z.object({ open: hhmm, close: hhmm })]) // null = closed
export const hoursSchema = z.object({
  mon: dayHours, tue: dayHours, wed: dayHours, thu: dayHours, fri: dayHours, sat: dayHours, sun: dayHours,
})

export const businessProfileSchema = z
  .object({ name: z.string().trim().min(1).max(120), timeZone, hours: hoursSchema })
  .partial()

export const faqSetSchema = z.object({
  approverName: z.string().trim().min(1, 'Who approved these answers?').max(120),
  items: z
    .array(
      z.object({
        question: z.string().trim().min(1).max(200, 'Keep questions under 200 characters.'),
        answer: z.string().trim().min(1).max(1000, 'Keep answers under 1,000 characters.'),
      }),
    )
    .max(MAX_FAQS, `Up to ${MAX_FAQS} FAQs.`),
})

// ---------- business dashboard (/app) ----------

/** Owners change hours and time zone directly; everything else goes to Pulse as a change request. */
export const businessHoursPatchSchema = businessProfileSchema.pick({ timeZone: true, hours: true })

const requestNote = z.string().trim().max(500, 'Keep the note under 500 characters.').optional()

export const routingSchema = z.object({
  callbackInbox: z.string().trim().toLowerCase().pipe(z.email('Enter the inbox email address.')),
  fallbackDestination: z.string().trim().min(1, 'Enter where calls and chats go when AI is off.').max(200),
})

const faqItem = z.object({
  question: z.string().trim().min(1, 'Enter the question.').max(200, 'Keep questions under 200 characters.'),
  answer: z.string().trim().min(1, 'Enter the answer.').max(1000, 'Keep answers under 1,000 characters.'),
})

export const changeRequestCreateSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('new_business'),
    details: z.object({
      name: z.string().trim().min(1, 'Enter the business or location name.').max(120),
      planCode: z.string().min(1, 'Choose a plan.'),
      timeZone,
      note: requestNote,
    }),
  }),
  z.object({ kind: z.literal('routing'), businessId: id, details: routingSchema.extend({ note: requestNote }) }),
  z.object({ kind: z.literal('faqs'), businessId: id, details: z.object({ items: z.array(faqItem).min(1, 'Add at least one FAQ.').max(MAX_FAQS) }) }),
  z.object({ kind: z.literal('plan_change'), businessId: id, details: z.object({ planCode: z.string().min(1, 'Choose a plan.'), note: requestNote }) }),
  z.object({ kind: z.literal('cancellation'), businessId: id, details: z.object({ note: requestNote }) }),
])

export const teamInviteSchema = z.object({
  name: z.string().trim().min(1, 'Enter their name.').max(120),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email('Enter their work email.')),
  businessIds: z.array(id).min(1, 'Choose at least one business.'),
})

export const appSettingsSchema = z.object({ notifyEmail: z.boolean() })

/** PATCH /api/profile: what people may change about themselves. */
export const profileUpdateSchema = z
  .object({ name: z.string().trim().min(1, 'Enter your name.').max(120, 'Keep your name under 120 characters.'), notifyEmail: z.boolean() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Change your name or your emails.', path: ['name'] })

// ---------- admin panel (step 4) ----------

/** Dashboard access: move a business to another live plan, or close screens the plan opens. */
export const subscriptionUpdateSchema = z
  .object({
    planCode: z.string().min(1, 'Choose a plan.'),
    closedScreens: z.array(z.enum(APP_SCREENS)).max(APP_SCREENS.length),
  })
  .partial()
  .refine((v) => v.planCode !== undefined || v.closedScreens !== undefined, { message: 'Change the plan or the screens.', path: ['planCode'] })

/** Approving a plan request: the admin confirms the plan, the business and the owner. */
export const planRequestDecisionSchema = z.discriminatedUnion('decision', [
  z.object({
    decision: z.literal('approve'),
    planCode: z.enum(LIVE_PLAN_CODES, 'Choose one of the plans available now.'),
    businessName: z.string().trim().min(1, 'Enter the business name.').max(120),
    timeZone: z.string().refine(isValidTimeZone, 'Choose a valid time zone.'),
    ownerName: z.string().trim().min(1, 'Enter the owner’s name.').max(120),
    ownerEmail: z.string().trim().toLowerCase().max(254).pipe(z.email('Enter the owner’s email.')),
    billingDay: z.coerce.number().int().min(1, 'Use a day from 1 to 28.').max(28, 'Use a day from 1 to 28.'),
    note: z.string().trim().max(500, 'Keep the note under 500 characters.').optional(),
  }),
  z.object({ decision: z.literal('reject'), note: z.string().trim().max(500, 'Keep the note under 500 characters.').optional() }),
])

/** The owner's setup, sent with "Submit for activation": every business of the account. */
export const activationRequestSchema = z.object({
  businesses: z
    .array(
      z.object({
        businessId: id,
        timeZone: z.string().refine(isValidTimeZone, 'Choose a valid time zone.'),
        hours: hoursSchema,
        callbackInbox: z.string().trim().toLowerCase().pipe(z.email('Enter the inbox email address.')),
        fallbackDestination: z.string().trim().min(1, 'Enter where calls and chats go when AI is off.').max(200),
        faqs: z.array(faqItem).min(1, 'Add at least one FAQ.').max(MAX_FAQS, `Up to ${MAX_FAQS} FAQs.`),
      }),
    )
    .min(1)
    .max(10),
})

export const changeRequestDecisionSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  note: z.string().trim().max(500, 'Keep the note under 500 characters.').optional(),
})

export const changeRequestListQuerySchema = z.object({
  status: z.enum(['pending', 'decided', 'all']).default('pending'),
})

/** A new version of a plan: the old version stays for the businesses on it. */
export const planVersionCreateSchema = z.object({
  monthlyCents: cents,
  setupCents: cents,
  limitsText: z.string().trim().min(1, 'Describe the limits.').max(200),
  allowances: z.record(z.string().regex(/^[a-zA-Z]+$/), z.number().int().min(0)),
})

export const billingStatusSchema = z
  .object({ setupFeeReceived: z.boolean(), invoiceStatus: z.enum(INVOICE_STATUSES) })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Change the setup fee or the invoice status.', path: ['invoiceStatus'] })

/** Admins create admin, lead staff and owner accounts. Business staff are invited by their owner. */
export const ADMIN_CREATABLE_ROLES = Object.freeze(['admin', 'lead_staff', 'owner'])
export const adminUserCreateSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter their name.').max(120),
    email: z.string().trim().toLowerCase().max(254).pipe(z.email('Enter their work email.')),
    role: z.enum(ADMIN_CREATABLE_ROLES, 'Choose a role.'),
    tenantId: blankToUndefined(id),
  })
  .refine((v) => v.role !== 'owner' || v.tenantId, { message: 'Choose the account this owner runs.', path: ['tenantId'] })

export const adminUserPatchSchema = z
  .object({ role: userRoleSchema, status: z.enum(['active', 'suspended']) })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Change the role or the status.', path: ['role'] })

export const adminUserListQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  role: blankToUndefined(userRoleSchema),
})

export const channelUpdateSchema = z
  .object({ state: channelStateSchema, monthlyLimit: z.number().int().min(0).nullable() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Change at least one field.')

export const channelSchema = z.object({
  id,
  businessId: id,
  kind: channelKindSchema,
  state: channelStateSchema,
  monthlyLimit: z.number().int().nullable(),
  allowedDomains: z.array(z.string()),
  phoneNumber: z.string().nullable(),
  // WhatsApp only: how the gateway's link is doing (null until it first connects).
  linkStatus: z.enum(['connected', 'reconnecting', 'needs_relink']).nullable().optional(),
  linkSeenAt: z.string().nullable().optional(),
})

export const businessSchema = z.object({
  id,
  tenantId: id,
  name: z.string(),
  timeZone: z.string(),
  hours: z.record(z.string(), z.unknown()),
  callbackInbox: z.string().nullable(),
  fallbackDestination: z.string().nullable(),
  channels: z.array(channelSchema),
})

export const tenantSchema = z.object({
  id,
  name: z.string(),
  status: z.enum(TENANT_STATUSES),
  planCode: z.string(),
  planVersion: z.string(),
  setupFeeCents: z.number().int(),
  monthlyRateCents: z.number().int(),
  allowances: z.record(z.string(), z.number()),
  privateException: z.boolean(),
  activationDate: date,
  billingDay: z.number().int(),
  businesses: z.array(businessSchema),
})

/** Staff view of their tenant (GET /api/tenant): no billing fields. */
export const tenantSummarySchema = tenantSchema.pick({ id: true, name: true, status: true, businesses: true })

export const tenantListItemSchema = z.object({
  id,
  name: z.string(),
  planCode: z.string(),
  status: z.enum(TENANT_STATUSES),
  channels: z.array(z.object({ businessName: z.string(), kind: channelKindSchema, state: channelStateSchema })),
  usageWarning: z.boolean(),
})

// ---------- usage (spec 11, 12) ----------

export const usageQuerySchema = z.object({
  cycle: z.union([z.literal('current'), z.literal('previous'), date]).default('current'),
  businessId: blankToUndefined(id),
  /** Admins only: one customer's businesses (export by customer). */
  tenantId: blankToUndefined(id),
  format: z.enum(['json', 'csv']).default('json'),
})

export const usageRowSchema = z.object({
  businessId: id,
  businessName: z.string(),
  tenantId: id,
  cycleStart: date,
  cycleEnd: date,
  voiceMinutesUsed: z.number(),
  voiceMinutesLimit: z.number().nullable(),
  chatSessionsUsed: z.number(),
  chatSessionsLimit: z.number().nullable(),
  // Only for a business with a WhatsApp channel.
  waConversationsUsed: z.number().optional(),
  waConversationsLimit: z.number().nullable().optional(),
  channels: z.array(z.object({ kind: channelKindSchema, state: channelStateSchema })),
})

export const usageResponseSchema = z.object({
  cycle: z.object({ start: date, end: date }),
  rows: z.array(usageRowSchema),
})

// ---------- activity log (spec 12) ----------

/** GET /api/admin/activity query string. Newest first, 50 per page. */
export const activityQuerySchema = z.object({
  level: blankToUndefined(z.enum(ACTIVITY_LEVELS)),
  tenantId: blankToUndefined(id),
  page: z.coerce.number().int().min(1).default(1),
})

export const activityListResponseSchema = z.object({
  items: z.array(activityEntrySchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  pageSize: z.number().int().positive(),
})

// ---------- chat widget (spec 10) ----------

export const widgetConfigQuerySchema = z.object({ siteKey: z.string().min(8).max(64) })
export const widgetConfigSchema = z.object({
  businessName: z.string(),
  greeting: z.string(),
  state: channelStateSchema,
})
export const chatRequestSchema = z.object({
  siteKey: z.string().min(8).max(64),
  sessionId: id,
  message: z.string().trim().min(1).max(500),
})
export const chatResponseSchema = z.object({
  reply: z.string().nullable(),
  repliesLeft: z.number().int().min(0),
  state: z.enum(['ok', 'handoff', 'fallback']),
})

// ---------- usage events (internal, written by voice/chat services) ----------

export const usageEventSchema = z.object({
  businessId: id,
  channelKind: channelKindSchema,
  kind: z.enum(USAGE_KINDS),
  quantity: z.number().positive(),
  occurredAt: timestamp,
  providerEventId: z.string().max(200).optional(),
})

// ---------- errors (spec 13) ----------

export const ERROR_CODES = Object.freeze({
  400: 'bad_request',
  401: 'sign_in_required',
  403: 'not_allowed',
  404: 'not_found',
  409: 'conflict',
  413: 'too_large',
  415: 'unsupported_media_type',
  422: 'invalid',
  429: 'slow_down',
  500: 'server_error',
})

/** More specific codes some endpoints use in place of the generic one for that status. */
export const SPECIFIC_ERROR_CODES = Object.freeze({
  accountSuspended: 'account_suspended', // 403 at sign-in or on any request
  csrfFailed: 'csrf_failed', // 403 when the CSRF token or Origin check fails
  mfaSetupRequired: 'mfa_setup_required', // 403 at sign-in: this role needs MFA and it is not set up
})

export const errorResponseSchema = z.object({
  error: z.object({
    code: z.enum([...Object.values(ERROR_CODES), ...Object.values(SPECIFIC_ERROR_CODES)]),
    message: z.string(),
    fieldErrors: z.record(z.string(), z.array(z.string())).optional(),
    current: z.unknown().optional(), // 409: the record as it is now
  }),
})

/** Turn a ZodError into { field: [messages] } for 422 responses and form display. */
export function fieldErrors(zodError) {
  const out = {}
  for (const issue of zodError.issues) {
    const key = issue.path.join('.') || '_form'
    ;(out[key] ??= []).push(issue.message)
  }
  return out
}
