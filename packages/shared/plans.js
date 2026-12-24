// The one versioned source of package prices and limits (spec 9). CAD, before tax, in cents.
// Change prices by adding a new version; tenants keep the version they signed up on.
// The private founding-client offer is deliberately not here and must never be shown.
// agents: what the plan switches on (voice, web_chat, form, saved_replies). Plans marked
// comingSoon (January) are shown as Coming soon and can never be switched on.

export const PLANS_VERSION = '2026-12-v1'

export const PLANS = Object.freeze([
  {
    code: 'reply_studio',
    agents: [], comingSoon: true,
    name: 'Reply Studio',
    monthlyCents: 2500,
    setupCents: 0,
    limitsText: '1 user, 1 brand and 100 AI-generated reply drafts',
    allowances: { replyDrafts: 100 },
  },
  {
    code: 'content_studio',
    agents: [], comingSoon: true,
    name: 'Content Studio',
    monthlyCents: 3500,
    setupCents: 0,
    limitsText: '12 social media post drafts and 4 short-form video scripts',
    allowances: { textDrafts: 12, videoScripts: 4 },
  },
  {
    code: 'whatsapp_lead_desk_care',
    agents: ['saved_replies'],
    name: 'WhatsApp Lead Desk',
    monthlyCents: 3900,
    setupCents: 0,
    fullSetupCents: 50000,
    setupNote: 'C$0 if ready; C$500 full setup',
    limitsText: '4 saved-reply updates and 1 greeting or away-message update',
    allowances: { savedReplyUpdates: 4, greetingRefreshes: 1 },
  },
  {
    code: 'review_reply_desk',
    agents: [], comingSoon: true,
    name: 'Review Assistant',
    monthlyCents: 4900,
    setupCents: 0,
    limitsText: '1 business location, 40 review response drafts and 1 customer feedback summary',
    allowances: { locations: 1, reviewDrafts: 40 },
  },
  {
    code: 'booking_assist',
    agents: [], comingSoon: true,
    name: 'Booking Assistant',
    monthlyCents: 5900,
    setupCents: 14900,
    limitsText: '1 booking page, 1 calendar, 3 appointment types and 100 booking requests',
    allowances: { bookingRequests: 100 },
  },
  {
    code: 'website_lead_desk',
    agents: ['web_chat', 'form'],
    name: 'Website Lead Desk',
    monthlyCents: 6900,
    setupCents: 19900,
    limitsText: '1 website, 25 approved FAQs and 200 chat sessions',
    allowances: { sites: 1, faqs: 25, chatSessions: 200 },
  },
  {
    code: 'ai_receptionist',
    agents: ['voice'],
    name: 'AI Receptionist',
    monthlyCents: 7900,
    setupCents: 14900,
    limitsText: '1 telephone number, 200 call minutes and 15 approved FAQs',
    allowances: { numbers: 1, voiceMinutes: 200, faqs: 15 },
  },
  {
    code: 'phone_web_lead_desk',
    agents: ['voice', 'web_chat'],
    name: 'Unified Lead Desk',
    monthlyCents: 9900,
    setupCents: 29900,
    limitsText: '1 telephone number, 1 website, 200 call minutes and 150 chat sessions',
    allowances: { numbers: 1, sites: 1, voiceMinutes: 200, chatSessions: 150 },
  },
].map((p) => Object.freeze({ ...p, version: PLANS_VERSION })))

// Business GrowthOS (/growthos): a managed campaign service, not a plan. It switches nothing on, so it
// is kept apart from PLANS and is only requested through the form.
export const GROWTH_OFFERS = Object.freeze([
  Object.freeze({ code: 'growth_pilot', name: '30-day Launch Pilot', priceCents: 249500 }),
  Object.freeze({ code: 'growth_managed', name: 'Managed Growth', priceCents: 149500 }),
])

export const PLAN_CODES = Object.freeze(PLANS.map((p) => p.code))

/**
 * The three products that had their own pages (/solutions/<slug>, now sections of /assistants), each
 * tied to one plan above. The website agent still links by these slugs; the web app sends them on.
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
