// The one versioned source of package prices and limits (spec 9). CAD, before tax, in cents.
// Change prices by adding a new version; tenants keep the version they signed up on.
// The private founding-client offer is deliberately not here and must never be shown.

export const PLANS_VERSION = '2026-12-v1'

export const PLANS = Object.freeze([
  {
    code: 'reply_studio',
    name: 'Reply Studio',
    monthlyCents: 2500,
    setupCents: 0,
    limitsText: '1 seat and brand; 100 reply drafts/month',
    allowances: { replyDrafts: 100 },
  },
  {
    code: 'content_studio',
    name: 'Content Studio',
    monthlyCents: 3500,
    setupCents: 0,
    limitsText: '12 text drafts, 4 short-video scripts/month',
    allowances: { textDrafts: 12, videoScripts: 4 },
  },
  {
    code: 'whatsapp_lead_desk_care',
    name: 'WhatsApp Lead Desk Care',
    monthlyCents: 3900,
    setupCents: 0,
    fullSetupCents: 50000,
    setupNote: 'C$0 if ready; C$500 full setup',
    limitsText: '4 saved-reply updates, 1 greeting or away refresh/month',
    allowances: { savedReplyUpdates: 4, greetingRefreshes: 1 },
  },
  {
    code: 'review_reply_desk',
    name: 'Review Reply Desk',
    monthlyCents: 4900,
    setupCents: 0,
    limitsText: '1 location; 40 drafts, monthly theme summary',
    allowances: { locations: 1, reviewDrafts: 40 },
  },
  {
    code: 'booking_assist',
    name: 'Booking Assist',
    monthlyCents: 5900,
    setupCents: 14900,
    limitsText: '1 page and calendar; 3 types; 100 requests/month',
    allowances: { bookingRequests: 100 },
  },
  {
    code: 'website_lead_desk',
    name: 'Website Lead Desk',
    monthlyCents: 6900,
    setupCents: 19900,
    limitsText: '1 site; 25 FAQs; 200 chats/month',
    allowances: { sites: 1, faqs: 25, chatSessions: 200 },
  },
  {
    code: 'ai_receptionist',
    name: 'AI Receptionist',
    monthlyCents: 7900,
    setupCents: 14900,
    limitsText: '1 number; 200 minutes/month; 15 FAQs',
    allowances: { numbers: 1, voiceMinutes: 200, faqs: 15 },
  },
  {
    code: 'phone_web_lead_desk',
    name: 'Phone + Web Lead Desk',
    monthlyCents: 9900,
    setupCents: 29900,
    limitsText: '1 number and site; 200 minutes, 150 chats/month',
    allowances: { numbers: 1, sites: 1, voiceMinutes: 200, chatSessions: 150 },
  },
].map((p) => Object.freeze({ ...p, version: PLANS_VERSION })))

export const PLAN_CODES = Object.freeze(PLANS.map((p) => p.code))

/**
 * The three products on the Solutions pages (/solutions/<slug>), each tied to one plan above so
 * prices and limits are read from PLANS, never repeated.
 */
export const SOLUTIONS = Object.freeze(
  [
    { slug: 'ai-receptionist', planCode: 'ai_receptionist' },
    { slug: 'website-lead-desk', planCode: 'website_lead_desk' },
    { slug: 'whatsapp-lead-desk', planCode: 'whatsapp_lead_desk_care' },
  ].map((s) => Object.freeze(s)),
)

export const planByCode = (code) => PLANS.find((p) => p.code === code) ?? null

/** 2500 -> 'C$25', 2550 -> 'C$25.50'. CAD, before tax. */
export function formatCad(cents) {
  const dollars = cents / 100
  return `C$${Number.isInteger(dollars) ? dollars.toLocaleString('en-CA') : dollars.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/** Setup line for a package card, e.g. 'C$0 setup', 'C$149 setup', or the plan's own note. */
export function setupText(plan) {
  return plan.setupNote ?? `${formatCad(plan.setupCents)} setup`
}

export const solutionBySlug = (slug) => SOLUTIONS.find((s) => s.slug === slug) ?? null

/**
 * One-line price for a solution card: 'C$79/month + C$149 setup'. A plan with a full-setup
 * price shows that instead ('C$39/month + C$500 full setup').
 */
export function priceLine(plan) {
  const setup = plan.fullSetupCents ? `${formatCad(plan.fullSetupCents)} full setup` : `${formatCad(plan.setupCents)} setup`
  return `${formatCad(plan.monthlyCents)}/month + ${setup}`
}
