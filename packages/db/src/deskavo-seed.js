// The local dashboard's starting data: Deskavo as the one business, with no sample leads,
// calls, usage or other businesses. `npm run db:reset` and the dev API's first start use this.
// Automated tests keep the sample businesses in seed-data.js (they need two businesses to prove
// one cannot see the other's leads).
//
// Deskavo is the platform's own account (tenants.internal): its leads are worked by lead staff,
// and admins run the platform. Business details below are placeholders to change in the admin panel.
import { PLANS } from '@pulse/shared'
import { DEV_AUTH } from './seed-data.js'

const TZ = 'America/Toronto'
const WEEKDAYS = { open: '09:00', close: '17:00' }
const HOURS = { mon: WEEKDAYS, tue: WEEKDAYS, wed: WEEKDAYS, thu: WEEKDAYS, fri: WEEKDAYS, sat: null, sun: null }

export const DESKAVO_IDS = Object.freeze({
  tenant: 'c6fbd869-6f7a-458d-9aa2-f1b8f8326361',
  business: '5161a195-d199-43fa-831a-f2159dadf944',
  users: Object.freeze({ admin: '6fef7c0c-d9dc-4788-9003-31cde43fb8bc', sales: 'e84b3089-0247-421b-8433-1ca2e0f4ee86', owner: 'c2c73455-4a20-439c-ac1a-66cf8080cac9' }),
  channels: Object.freeze({ form: '61e178d6-17a1-47e3-9d2d-17b6f7525006', webChat: 'bf7a8fab-5bd3-4728-b5ed-9ab639ae5921' }),
})

/** Local sign-ins for the Deskavo dashboard (dev sign-in: the shared local password in DEV_AUTH). */
export const DESKAVO_LOGINS = Object.freeze([
  Object.freeze({ email: 'admin@deskavo.test', name: 'Deskavo Admin', role: 'admin', sees: 'Admin panel: businesses, plans, usage, users, activity, website agent' }),
  Object.freeze({ email: 'sales@deskavo.test', name: 'Deskavo Sales', role: 'lead_staff', sees: 'Deskavo’s leads: demo requests and enquiries from the website agent and form' }),
  Object.freeze({ email: 'owner@deskavo.test', name: 'Deskavo Owner', role: 'owner', sees: 'Deskavo’s business dashboard: its leads, website chat, usage and plan, like any subscriber' }),
])

const PLAN_CODE = 'website_lead_desk'

export function buildDeskavoSeed({ now = new Date() } = {}) {
  const plan = PLANS.find((p) => p.code === PLAN_CODE)
  const today = now.toISOString().slice(0, 10)
  const { tenant: T, business: B, users: U, channels: C } = DESKAVO_IDS

  const plans = PLANS.map((p) => ({
    code: p.code, version: p.version, name: p.name, monthlyCents: p.monthlyCents,
    setupCents: p.setupCents, limitsText: p.limitsText, allowances: p.allowances,
  }))

  const tenants = [{
    id: T, name: 'Deskavo', status: 'active', planCode: plan.code, planVersion: plan.version,
    // Deskavo's own account does not bill itself.
    setupFeeCents: 0, monthlyRateCents: 0, allowances: plan.allowances, privateException: true, internal: true,
    setupFeeReceived: true, invoiceStatus: 'not_sent', activationDate: today, billingDay: 1,
  }]

  const businesses = [{
    id: B, tenantId: T, name: 'Deskavo', timeZone: TZ, hours: HOURS,
    callbackInbox: 'sales@deskavo.test', fallbackDestination: 'sales@deskavo.test',
  }]

  const ID_BY_ROLE = { admin: U.admin, lead_staff: U.sales, owner: U.owner }
  const users = DESKAVO_LOGINS.map((l) => ({
    id: ID_BY_ROLE[l.role], email: l.email, name: l.name, role: l.role,
    // The owner belongs to Deskavo's account and uses its business dashboard; the platform's
    // admin and lead staff belong to no account.
    tenantId: l.role === 'owner' ? T : null, status: 'active',
    // Two-step sign-in for everyone (codes from DEV_AUTH.totpSecret locally).
    mfaEnabled: true,
  }))

  const channels = [
    { id: C.form, businessId: B, kind: 'form', state: 'on', monthlyLimit: null, siteKey: null, allowedDomains: [], phoneNumber: null },
    {
      id: C.webChat, businessId: B, kind: 'web_chat', state: 'on', monthlyLimit: plan.allowances?.chatSessions ?? null,
      siteKey: 'pk_deskavo_4ee7757911f0ffd3', allowedDomains: ['localhost'], phoneNumber: null,
    },
  ]

  return {
    today, plans, tenants, businesses, users, channels,
    memberships: [{ userId: U.sales, businessId: B }],
    // Deskavo's business is on its own plan, like a subscriber, so its owner's dashboard shows that plan's screens.
    subscriptions: [{ businessId: B, tenantId: T, planCode: plan.code, planVersion: plan.version, activationDate: today, billingDay: 1, closedScreens: [] }],
    voiceCalls: [], changeRequests: [], faqSets: [], faqs: [],
    leads: [], notes: [], usageEvents: [],
    activity: [{ tenantId: T, businessId: null, actorId: null, action: 'tenant.activated', entityType: 'tenant', entityId: T, level: 'info', details: {}, createdAt: now.toISOString() }],
  }
}

export { DEV_AUTH }
