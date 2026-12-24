// MSW handlers for every endpoint in docs/api.md, backed by the in-memory store.
// Request bodies and queries are checked with the same Zod schemas the real API will use.
import { http, HttpResponse } from 'msw'
import {
  ERROR_CODES,
  adminUserCreateSchema,
  adminUserListQuerySchema,
  adminUserPatchSchema,
  billingStatusSchema,
  changeRequestDecisionSchema,
  changeRequestListQuerySchema,
  planVersionCreateSchema,
  subscriptionUpdateSchema,
  channelUpdateSchema,
  whatsappChannelCreateSchema,
  chatRequestSchema,
  faqSetSchema,
  fieldErrors,
  businessProfileSchema,
  profileUpdateSchema,
  appSettingsSchema,
  businessHoursPatchSchema,
  changeRequestCreateSchema,
  teamInviteSchema,
  inquiryRequestSchema,
  activationRequestSchema,
  planRequestDecisionSchema,
  planRequestSchema,
  isSpamTrapFilled,
  leadListQuerySchema,
  leadPatchSchema,
  SIGN_IN_PORTALS,
  loginSchema,
  manualLeadSchema,
  mfaSchema,
  noteCreateSchema,
  resetRequestSchema,
  routingSchema,
  tenantCreateSchema,
  tenantStatusChangeSchema,
  usageQuerySchema,
  widgetConfigQuerySchema,
  MFA_REQUIRED_ROLES,
  SUBSCRIBER_ROLES,
  USER_ROLES,
} from '@pulse/shared'
import { DEV_AUTH } from '@pulse/db/seed-data'

const SETUP_SECRET = DEV_AUTH.totpSecret
const setupKey = (email) => ({ secret: SETUP_SECRET, uri: `otpauth://totp/Deskavo:${encodeURIComponent(email)}?secret=${SETUP_SECRET}&issuer=Deskavo` })

const API = '*/api'

const MESSAGES = {
  400: 'That request was not understood.',
  401: 'Please sign in.',
  403: 'You do not have access to this.',
  404: 'Not found.',
  409: 'Someone else changed this. Review the latest version and try again.',
  422: 'Check the highlighted fields.',
  429: 'Too many attempts. Please wait a moment.',
  500: 'Something went wrong. Please try again.',
}

export function problem(status, extra = {}) {
  return HttpResponse.json({ error: { code: ERROR_CODES[status], message: MESSAGES[status], ...extra } }, { status })
}

const csv = (body, filename) =>
  new HttpResponse(body, {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${filename}"` },
  })

async function readJson(request) {
  try {
    return await request.json()
  } catch {
    return undefined
  }
}

const query = (request) => Object.fromEntries(new URL(request.url).searchParams)

/**
 * store: from createStore(). defaultEmail: who is "signed in" before anyone logs in through the
 * mock (tests). Tests can also pick a user per request with the `x-mock-user: <email>` header.
 * Sign-in mirrors the dev provider in apps/api: password "demo", and the MFA users then enter a
 * code (the mock accepts any 6 digits, since the browser cannot share the server's clock check).
 */
export function createHandlers(store, { defaultEmail = null } = {}) {
  let sessionEmail = defaultEmail
  let challengeEmail = null
  let setupEmail = null

  const currentUser = (request) => {
    const u = store.userByEmail(request.headers.get('x-mock-user') ?? sessionEmail)
    return u && u.status === 'active' ? u : null
  }

  /** Wraps a handler: 401 without a user, 403 if the role is wrong, 422 on bad input. */
  const route = (roles, fn) => async ({ request, params }) => {
    const u = currentUser(request)
    if (roles && !u) return problem(401)
    if (roles && !roles.includes(u.role)) return problem(403)
    return fn({ request, params, user: u })
  }
  const signedIn = USER_ROLES
  const usageRoles = ['admin', 'owner', 'business_staff']
  const adminOnly = ['admin']

  const parse = (schema, value) => {
    const r = schema.safeParse(value)
    return r.success ? { data: r.data } : { invalid: problem(422, { fieldErrors: fieldErrors(r.error) }) }
  }

  /** Owners and business staff, on one screen: 404 when no business of theirs opens it. */
  const app = (name, fn) =>
    route(SUBSCRIBER_ROLES, (ctx) => (store.scope(ctx.user, name).length ? fn(ctx) : problem(404)))

  const appRoutes = () => [
    http.get(`${API}/app/overview`, app('overview', ({ user }) => HttpResponse.json(store.appOverview(user)))),
    http.get(`${API}/app/calls`, app('calls', ({ request, user }) => {
      const q = query(request)
      const out = store.appCalls(user, { businessId: q.businessId, page: Math.max(1, Number(q.page) || 1) })
      return out ? HttpResponse.json(out) : problem(404)
    })),
    http.get(`${API}/app/chat-widget`, app('chat_widget', ({ user }) => HttpResponse.json(store.appChatWidget(user)))),
    http.get(`${API}/app/businesses`, app('businesses', ({ user }) => HttpResponse.json(store.appBusinesses(user)))),
    http.get(`${API}/app/businesses/:id`, app('businesses', ({ params, user }) => {
      const b = store.appBusiness(user, params.id)
      return b ? HttpResponse.json(b) : problem(404)
    })),
    http.patch(`${API}/app/businesses/:id`, app('businesses', async ({ request, params, user }) => {
      const { data, invalid } = parse(businessHoursPatchSchema, (await readJson(request)) ?? {})
      if (invalid) return invalid
      const r = store.appUpdateHours(user, params.id, data)
      if (r.error === 'not_found') return problem(404)
      if (r.error) return problem(422, { fieldErrors: r.fieldErrors })
      return new HttpResponse(null, { status: 204 })
    })),
    http.post(`${API}/app/change-requests`, route(['owner'], async ({ request, user }) => {
      const { data, invalid } = parse(changeRequestCreateSchema, (await readJson(request)) ?? {})
      if (invalid) return invalid
      const r = store.appChangeRequest(user, data)
      if (r.error === 'not_found') return problem(404)
      if (r.error === 'conflict') return problem(409, { message: 'A request like this is already waiting for Deskavo. You will hear back soon.' })
      if (r.error) return problem(422, { fieldErrors: r.fieldErrors })
      return HttpResponse.json(r.request, { status: 201 })
    })),
    // Setup of a new account (step 6): owners only, and only while the account is onboarding.
    http.get(`${API}/app/setup`, route(['owner'], ({ user }) => {
      const out = store.appSetup(user)
      return out ? HttpResponse.json(out) : problem(404)
    })),
    http.post(`${API}/app/activation`, route(['owner'], async ({ request, user }) => {
      const { data, invalid } = parse(activationRequestSchema, (await readJson(request)) ?? {})
      if (invalid) return invalid
      const r = store.submitActivation(user, data)
      if (r.error === 'not_found') return problem(404)
      if (r.error === 'conflict') return problem(409, { message: 'Your setup is already with Deskavo. You will hear back soon.' })
      if (r.error) return problem(422, { fieldErrors: { [r.field]: [r.message] } })
      return HttpResponse.json(r.request, { status: 201 })
    })),
    http.get(`${API}/app/whatsapp`, route(['owner'], ({ user }) => (store.scope(user, 'whatsapp').length ? HttpResponse.json(store.appWhatsApp(user)) : problem(404)))),
    http.patch(`${API}/app/whatsapp/:businessId`, route(['owner'], async ({ request, params, user }) => {
      const body = await readJson(request)
      if (!['on', 'fallback'].includes(body?.assistant)) return problem(422, { fieldErrors: { assistant: ['Choose who answers.'] } })
      const r = store.appWhatsAppAssistant(user, params.businessId, body.assistant)
      if (r.status === 204) return new HttpResponse(null, { status: 204 })
      return problem(r.status, r.message ? { message: r.message } : {})
    })),
    http.get(`${API}/app/agents`, app('agents', ({ user }) => HttpResponse.json(store.appAgents(user)))),
    http.get(`${API}/app/billing`, app('billing', ({ user }) => HttpResponse.json(store.appBilling(user)))),
    http.get(`${API}/app/team`, app('team', ({ user }) => HttpResponse.json(store.appTeam(user)))),
    http.post(`${API}/app/team`, app('team', async ({ request, user }) => {
      const { data, invalid } = parse(teamInviteSchema, (await readJson(request)) ?? {})
      if (invalid) return invalid
      const r = store.appInvite(user, data)
      if (r.error === 'not_found') return problem(404)
      if (r.error) return problem(409, { fieldErrors: r.fieldErrors })
      return HttpResponse.json(r.member, { status: 201 })
    })),
    http.delete(`${API}/app/team/:id`, app('team', ({ params, user }) =>
      store.appRemove(user, params.id) ? new HttpResponse(null, { status: 204 }) : problem(404))),
    http.get(`${API}/app/settings`, app('settings', ({ user }) => HttpResponse.json(store.appSettings(user)))),
    http.patch(`${API}/app/settings`, app('settings', async ({ request, user }) => {
      const { data, invalid } = parse(appSettingsSchema, (await readJson(request)) ?? {})
      if (invalid) return invalid
      return HttpResponse.json(store.appUpdateSettings(user, data))
    })),
  ]

  const adminPanelRoutes = () => [
    http.get(`${API}/admin/overview`, route(adminOnly, () => HttpResponse.json(store.adminOverview()))),
    http.get(`${API}/admin/tenants/:id/access`, route(adminOnly, ({ params }) => {
      const view = store.access(params.id)
      return view ? HttpResponse.json(view) : problem(404)
    })),
    http.patch(`${API}/admin/businesses/:id/subscription`, route(adminOnly, async ({ request, params, user }) => {
      const { data, invalid } = parse(subscriptionUpdateSchema, (await readJson(request)) ?? {})
      if (invalid) return invalid
      const r = store.updateSubscription(user, params.id, data)
      if (r.error === 'not_found') return problem(404)
      if (r.error) return problem(422, { fieldErrors: { [r.field]: [r.message] } })
      return HttpResponse.json(r.view)
    })),
    http.patch(`${API}/admin/tenants/:id/billing`, route(adminOnly, async ({ request, params, user }) => {
      const { data, invalid } = parse(billingStatusSchema, (await readJson(request)) ?? {})
      if (invalid) return invalid
      const out = store.billingStatus(user, params.id, data)
      return out ? HttpResponse.json(out) : problem(404)
    })),
    http.get(`${API}/admin/change-requests`, route(adminOnly, ({ request }) => {
      const r = changeRequestListQuerySchema.safeParse(query(request))
      if (!r.success) return problem(400)
      return HttpResponse.json(store.listRequests(r.data.status))
    })),
    http.post(`${API}/admin/change-requests/:id/decision`, route(adminOnly, async ({ request, params, user }) => {
      const { data, invalid } = parse(changeRequestDecisionSchema, (await readJson(request)) ?? {})
      if (invalid) return invalid
      const r = store.decideRequest(user, params.id, data)
      if (r.error === 'not_found') return problem(404)
      if (r.error === 'conflict') return problem(409, { message: 'Someone already decided this request. Refresh to see the latest.' })
      if (r.error) return problem(422, { fieldErrors: { decision: [r.message] } })
      return HttpResponse.json(r.request)
    })),
    http.get(`${API}/admin/plan-requests`, route(adminOnly, ({ request }) => {
      const r = changeRequestListQuerySchema.safeParse(query(request))
      if (!r.success) return problem(400)
      return HttpResponse.json(store.listPlanRequests(r.data.status))
    })),
    http.post(`${API}/admin/plan-requests/:id/decision`, route(adminOnly, async ({ request, params, user }) => {
      const { data, invalid } = parse(planRequestDecisionSchema, (await readJson(request)) ?? {})
      if (invalid) return invalid
      const r = store.decidePlanRequest(user, params.id, data)
      if (r.error === 'not_found') return problem(404)
      if (r.error === 'conflict') return problem(409, { message: 'Someone already decided this request. Refresh to see the latest.' })
      if (r.error) return problem(422, { fieldErrors: { [r.field]: [r.message] } })
      return HttpResponse.json(r.request)
    })),
    http.get(`${API}/admin/plans`, route(adminOnly, () => HttpResponse.json(store.listPlans()))),
    http.post(`${API}/admin/plans/:code/versions`, route(adminOnly, async ({ request, params, user }) => {
      const { data, invalid } = parse(planVersionCreateSchema, (await readJson(request)) ?? {})
      if (invalid) return invalid
      const plan = store.createPlanVersion(user, params.code, data)
      return plan ? HttpResponse.json(plan, { status: 201 }) : problem(404)
    })),
    http.get(`${API}/admin/users`, route(adminOnly, ({ request }) => {
      const r = adminUserListQuerySchema.safeParse(query(request))
      if (!r.success) return problem(400)
      return HttpResponse.json(store.listUsers(r.data))
    })),
    http.post(`${API}/admin/users`, route(adminOnly, async ({ request, user }) => {
      const { data, invalid } = parse(adminUserCreateSchema, (await readJson(request)) ?? {})
      if (invalid) return invalid
      const r = store.createUser(user, data)
      if (r.error === 'conflict') return problem(409, { fieldErrors: r.fieldErrors })
      if (r.error) return problem(422, { fieldErrors: r.fieldErrors })
      return HttpResponse.json({ ...r.user, passwordSet: false, inviteSent: true, invite: 'sent' }, { status: 201 })
    })),
    http.patch(`${API}/admin/users/:id`, route(adminOnly, async ({ request, params, user }) => {
      const { data, invalid } = parse(adminUserPatchSchema, (await readJson(request)) ?? {})
      if (invalid) return invalid
      const r = store.updateUser(user, params.id, data)
      if (r.error === 'not_found') return problem(404)
      if (r.error) return problem(422, { fieldErrors: { [r.field]: [r.message] } })
      return HttpResponse.json(r.user)
    })),
    http.post(`${API}/admin/users/:id/reset-mfa`, route(adminOnly, ({ params, user }) => {
      const r = store.resetMfa(user, params.id)
      if (r.error === 'not_found') return problem(404)
      if (r.error) return problem(422, { fieldErrors: { mfa: [r.message] } })
      return HttpResponse.json(r.user)
    })),
  ]

  return [
    // ---------- public ----------
    http.post(`${API}/inquiries`, route(null, async ({ request }) => {
      const body = await readJson(request)
      if (isSpamTrapFilled(body)) return HttpResponse.json({ leadId: crypto.randomUUID(), reference: 'PL-000000' }, { status: 201 })
      const { data, invalid } = parse(inquiryRequestSchema, body)
      if (invalid) return invalid
      const { status, body: out } = store.createInquiry(data)
      return HttpResponse.json(out, { status })
    })),

    http.post(`${API}/plan-requests`, route(null, async ({ request }) => {
      const body = await readJson(request)
      if (isSpamTrapFilled(body)) return HttpResponse.json({ reference: 'PR-000000' }, { status: 201 })
      const { data, invalid } = parse(planRequestSchema, body)
      if (invalid) return invalid
      const { status, body: out } = store.createPlanRequest(data)
      return HttpResponse.json(out, { status })
    })),

    http.get(`${API}/widget/config`, route(null, ({ request }) => {
      const { data, invalid } = parse(widgetConfigQuerySchema, query(request))
      if (invalid) return invalid
      const config = store.widgetConfig(data.siteKey)
      return config ? HttpResponse.json(config) : problem(404)
    })),

    http.post(`${API}/chat`, route(null, async ({ request }) => {
      const { data, invalid } = parse(chatRequestSchema, await readJson(request))
      if (invalid) return invalid
      const reply = store.chat(data)
      return reply ? HttpResponse.json(reply) : problem(404)
    })),

    // ---------- auth ----------
    http.post(`${API}/auth/login`, route(null, async ({ request }) => {
      const { data, invalid } = parse(loginSchema, await readJson(request))
      if (invalid) return invalid
      const u = store.userByEmail(data.email)
      // Mock only: any seeded .test user signs in with the password "demo". Same message for every failure.
      if (!u || data.password !== DEV_AUTH.password) return problem(401, { message: 'That email and password do not match. Check them and try again.' })
      // Like the API: each sign-in tab lets in only its own roles.
      if (data.portal && !SIGN_IN_PORTALS[data.portal].includes(u.role)) {
        const tab = u.role === 'admin' ? 'Admin' : u.role === 'lead_staff' ? 'Lead staff' : 'Business'
        const kind = u.role === 'admin' ? 'an admin' : u.role === 'lead_staff' ? 'a lead staff' : 'a business'
        return problem(403, { message: `This is ${kind} account. Sign in on the ${tab} tab.` })
      }
      if (u.status !== 'active') return HttpResponse.json({ error: { code: 'account_suspended', message: 'This account is suspended. Contact Deskavo support to restore access.' } }, { status: 403 })
      if (u.mfaEnabled) {
        challengeEmail = u.email
        return HttpResponse.json({ mfaRequired: true })
      }
      if (MFA_REQUIRED_ROLES.includes(u.role)) {
        setupEmail = u.email
        return HttpResponse.json({ mfaSetup: setupKey(u.email) })
      }
      sessionEmail = u.email
      return HttpResponse.json(store.me(u))
    })),
    http.post(`${API}/auth/mfa`, route(null, async ({ request }) => {
      const { invalid } = parse(mfaSchema, await readJson(request))
      if (invalid) return invalid
      const u = store.userByEmail(challengeEmail)
      if (!u) return problem(401, { message: 'Your sign-in timed out. Enter your email and password again.' })
      challengeEmail = null
      sessionEmail = u.email
      return HttpResponse.json(store.me(u))
    })),
    http.post(`${API}/auth/mfa/setup`, route(null, async ({ request }) => {
      const { invalid } = parse(mfaSchema, await readJson(request))
      if (invalid) return invalid
      const u = store.userByEmail(setupEmail)
      if (!u) return problem(401, { message: 'Your sign-in timed out. Enter your email and password again.' })
      setupEmail = null
      store.enableMfa(u)
      sessionEmail = u.email
      return HttpResponse.json(store.me(u))
    })),
    http.post(`${API}/auth/mfa/enroll`, route(signedIn, ({ user }) => {
      if (user.mfaEnabled) return problem(409, { message: 'Two-step sign-in is already on for this account.' })
      setupEmail = user.email
      return HttpResponse.json(setupKey(user.email))
    })),
    http.post(`${API}/auth/mfa/enroll/confirm`, route(signedIn, async ({ request, user }) => {
      const { invalid } = parse(mfaSchema, await readJson(request))
      if (invalid) return invalid
      if (setupEmail !== user.email) return problem(401, { message: 'Your sign-in timed out. Enter your email and password again.' })
      setupEmail = null
      store.enableMfa(user)
      return HttpResponse.json({ mfaEnabled: true })
    })),
    http.post(`${API}/auth/logout`, () => {
      sessionEmail = null
      return new HttpResponse(null, { status: 204 })
    }),
    http.post(`${API}/auth/reset`, route(null, async ({ request }) => {
      const { invalid } = parse(resetRequestSchema, await readJson(request))
      return invalid ?? new HttpResponse(null, { status: 202 })
    })),
    http.get(`${API}/auth/csrf`, route(signedIn, () => HttpResponse.json({ token: 'mock-csrf-token' }))),
    http.get(`${API}/me`, route(signedIn, ({ user }) => HttpResponse.json(store.me(user)))),
    http.get(`${API}/profile`, route(signedIn, ({ user }) => HttpResponse.json(store.profile(user)))),
    http.patch(`${API}/profile`, route(signedIn, async ({ request, user }) => {
      const { data, invalid } = parse(profileUpdateSchema, (await readJson(request)) ?? {})
      return invalid ?? HttpResponse.json(store.updateProfile(user, data))
    })),
    http.get(`${API}/members`, route(signedIn, ({ user }) => HttpResponse.json(store.members(user)))),

    // ---------- leads ----------
    http.get(`${API}/leads/export`, route(signedIn, ({ request, user }) => {
      const { data, invalid } = parse(leadListQuerySchema, query(request))
      if (invalid) return invalid
      return csv(store.exportLeads(user, data), `leads-${new Date().toISOString().slice(0, 10)}.csv`)
    })),
    http.get(`${API}/leads`, route(signedIn, ({ request, user }) => {
      const { data, invalid } = parse(leadListQuerySchema, query(request))
      if (invalid) return invalid
      return HttpResponse.json(store.listLeads(user, data))
    })),
    http.post(`${API}/leads`, route(signedIn, async ({ request, user }) => {
      const { data, invalid } = parse(manualLeadSchema, await readJson(request))
      if (invalid) return invalid
      const r = store.createManualLead(user, data)
      if (r.error === 'not_found') return problem(404)
      if (r.error) return problem(422, { fieldErrors: r.fieldErrors })
      return HttpResponse.json(r.lead, { status: 201 })
    })),
    http.get(`${API}/leads/:id`, route(signedIn, ({ params, user }) => {
      const lead = store.getLead(user, params.id)
      return lead ? HttpResponse.json(lead) : problem(404)
    })),
    http.patch(`${API}/leads/:id`, route(signedIn, async ({ request, params, user }) => {
      if (!store.findLead(user, params.id)) return problem(404)
      const { data, invalid } = parse(leadPatchSchema, await readJson(request))
      if (invalid) return invalid
      const r = store.patchLead(user, params.id, data)
      if (r.error === 'not_found') return problem(404)
      if (r.error === 'conflict') return problem(409, { current: r.current })
      if (r.error) return problem(422, { fieldErrors: r.fieldErrors })
      return HttpResponse.json(r.lead)
    })),
    http.get(`${API}/leads/:id/notes`, route(signedIn, ({ params, user }) =>
      store.findLead(user, params.id) ? HttpResponse.json(store.listNotes(params.id)) : problem(404))),
    http.post(`${API}/leads/:id/notes`, route(signedIn, async ({ request, params, user }) => {
      if (!store.findLead(user, params.id)) return problem(404)
      const { data, invalid } = parse(noteCreateSchema, await readJson(request))
      if (invalid) return invalid
      return HttpResponse.json(store.addNote(user, params.id, data.body), { status: 201 })
    })),
    http.get(`${API}/leads/:id/history`, route(signedIn, ({ params, user }) =>
      store.findLead(user, params.id) ? HttpResponse.json(store.history(params.id)) : problem(404))),

    // ---------- tenant and usage ----------
    http.get(`${API}/tenant`, route(SUBSCRIBER_ROLES, ({ user }) => {
      const t = store.staffTenant(user)
      return t ? HttpResponse.json(t) : problem(404)
    })),
    http.get(`${API}/usage`, route(usageRoles, ({ request, user }) => {
      const { data, invalid } = parse(usageQuerySchema, query(request))
      if (invalid) return invalid
      if (user.role !== 'admin' && store.scope(user, 'usage').length === 0) return problem(404)
      if (data.tenantId && user.role !== 'admin') return problem(404)
      if (data.businessId && !store.scope(user, 'usage').includes(data.businessId)) return problem(404)
      const result = store.usage(user, data)
      return data.format === 'csv' ? csv(store.usageCsv(result), `usage-${result.cycle.start}.csv`) : HttpResponse.json(result)
    })),

    // ---------- admin ----------
    http.get(`${API}/admin/tenants`, route(adminOnly, ({ request }) => HttpResponse.json(store.listTenants(query(request).q)))),
    http.post(`${API}/admin/tenants`, route(adminOnly, async ({ request, user }) => {
      const { data, invalid } = parse(tenantCreateSchema, await readJson(request))
      if (invalid) return invalid
      return HttpResponse.json(store.createTenant(user, data), { status: 201 })
    })),
    http.get(`${API}/admin/tenants/:id`, route(adminOnly, ({ params }) => {
      const t = store.getTenant(params.id)
      return t ? HttpResponse.json(t) : problem(404)
    })),
    http.post(`${API}/admin/tenants/:id/status`, route(adminOnly, async ({ request, params, user }) => {
      const { data, invalid } = parse(tenantStatusChangeSchema, await readJson(request))
      if (invalid) return invalid
      const r = store.changeTenantStatus(user, params.id, data)
      if (r.error === 'not_found') return problem(404)
      if (r.error === 'conflict') return problem(409, { message: r.message ?? 'The account is already in that state.' })
      return HttpResponse.json(r.tenant)
    })),
    http.patch(`${API}/admin/businesses/:id`, route(adminOnly, async ({ request, params, user }) => {
      const { data, invalid } = parse(businessProfileSchema, await readJson(request))
      if (invalid) return invalid
      const b = store.updateBusiness(user, params.id, data, 'business.profile_changed')
      return b ? HttpResponse.json(b) : problem(404)
    })),
    http.get(`${API}/admin/businesses/:id/faqs`, route(adminOnly, ({ params }) =>
      store.db.businesses.some((b) => b.id === params.id) ? HttpResponse.json(store.liveFaqs(params.id)) : problem(404))),
    http.put(`${API}/admin/businesses/:id/faqs`, route(adminOnly, async ({ request, params, user }) => {
      const { data, invalid } = parse(faqSetSchema, await readJson(request))
      if (invalid) return invalid
      const set = store.publishFaqs(user, params.id, data)
      return set ? HttpResponse.json(set, { status: 201 }) : problem(404)
    })),
    http.patch(`${API}/admin/businesses/:id/routing`, route(adminOnly, async ({ request, params, user }) => {
      const { data, invalid } = parse(routingSchema, await readJson(request))
      if (invalid) return invalid
      const b = store.updateBusiness(user, params.id, data, 'routing.changed')
      return b ? HttpResponse.json(b) : problem(404)
    })),
    http.patch(`${API}/admin/channels/:id`, route(adminOnly, async ({ request, params, user }) => {
      const { data, invalid } = parse(channelUpdateSchema, await readJson(request))
      if (invalid) return invalid
      const c = store.updateChannel(user, params.id, data)
      return c ? HttpResponse.json(c) : problem(404)
    })),
    http.post(`${API}/admin/businesses/:id/whatsapp`, route(adminOnly, async ({ request, params, user }) => {
      const { data, invalid } = parse(whatsappChannelCreateSchema, await readJson(request))
      if (invalid) return invalid
      const out = store.addWhatsApp(user, params.id, data)
      if (out.status === 201) return HttpResponse.json(out.channel, { status: 201 })
      return problem(out.status, out.fieldErrors ? { message: out.fieldErrors.phoneNumber[0], fieldErrors: out.fieldErrors } : {})
    })),
    http.get(`${API}/admin/whatsapp`, route(adminOnly, () => HttpResponse.json(store.whatsAppNumbers()))),
    http.get(`${API}/admin/activity`, route(adminOnly, ({ request }) => {
      const q = query(request)
      return HttpResponse.json(store.listActivity({ level: q.level, tenantId: q.tenantId, page: Number(q.page) || 1 }))
    })),
    ...adminPanelRoutes(),
    // ---------- business dashboard ----------
    ...appRoutes(),
  ]
}
