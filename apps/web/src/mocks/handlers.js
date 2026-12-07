// MSW handlers for every endpoint in docs/api.md, backed by the in-memory store.
// Request bodies and queries are checked with the same Zod schemas the real API will use.
import { http, HttpResponse } from 'msw'
import {
  ERROR_CODES,
  channelUpdateSchema,
  chatRequestSchema,
  faqSetSchema,
  fieldErrors,
  businessProfileSchema,
  inquiryRequestSchema,
  isSpamTrapFilled,
  leadListQuerySchema,
  leadPatchSchema,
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
} from '@pulse/shared'
import { DEV_AUTH } from '@pulse/db/seed-data'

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
  const staffOrAdmin = ['staff', 'admin']
  const adminOnly = ['admin']

  const parse = (schema, value) => {
    const r = schema.safeParse(value)
    return r.success ? { data: r.data } : { invalid: problem(422, { fieldErrors: fieldErrors(r.error) }) }
  }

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
      if (u.status !== 'active') return HttpResponse.json({ error: { code: 'account_suspended', message: 'This account is suspended. Contact Deskavo support to restore access.' } }, { status: 403 })
      if (DEV_AUTH.mfaEmails.includes(u.email)) {
        challengeEmail = u.email
        return HttpResponse.json({ mfaRequired: true })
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
    http.post(`${API}/auth/logout`, () => {
      sessionEmail = null
      return new HttpResponse(null, { status: 204 })
    }),
    http.post(`${API}/auth/reset`, route(null, async ({ request }) => {
      const { invalid } = parse(resetRequestSchema, await readJson(request))
      return invalid ?? new HttpResponse(null, { status: 202 })
    })),
    http.get(`${API}/auth/csrf`, route(staffOrAdmin, () => HttpResponse.json({ token: 'mock-csrf-token' }))),
    http.get(`${API}/me`, route(staffOrAdmin, ({ user }) => HttpResponse.json(store.me(user)))),
    http.get(`${API}/members`, route(staffOrAdmin, ({ user }) => HttpResponse.json(store.members(user)))),

    // ---------- leads ----------
    http.get(`${API}/leads/export`, route(staffOrAdmin, ({ request, user }) => {
      const { data, invalid } = parse(leadListQuerySchema, query(request))
      if (invalid) return invalid
      return csv(store.exportLeads(user, data), `leads-${new Date().toISOString().slice(0, 10)}.csv`)
    })),
    http.get(`${API}/leads`, route(staffOrAdmin, ({ request, user }) => {
      const { data, invalid } = parse(leadListQuerySchema, query(request))
      if (invalid) return invalid
      return HttpResponse.json(store.listLeads(user, data))
    })),
    http.post(`${API}/leads`, route(staffOrAdmin, async ({ request, user }) => {
      const { data, invalid } = parse(manualLeadSchema, await readJson(request))
      if (invalid) return invalid
      const r = store.createManualLead(user, data)
      if (r.error === 'not_found') return problem(404)
      if (r.error) return problem(422, { fieldErrors: r.fieldErrors })
      return HttpResponse.json(r.lead, { status: 201 })
    })),
    http.get(`${API}/leads/:id`, route(staffOrAdmin, ({ params, user }) => {
      const lead = store.getLead(user, params.id)
      return lead ? HttpResponse.json(lead) : problem(404)
    })),
    http.patch(`${API}/leads/:id`, route(staffOrAdmin, async ({ request, params, user }) => {
      if (!store.findLead(user, params.id)) return problem(404)
      const { data, invalid } = parse(leadPatchSchema, await readJson(request))
      if (invalid) return invalid
      const r = store.patchLead(user, params.id, data)
      if (r.error === 'not_found') return problem(404)
      if (r.error === 'conflict') return problem(409, { current: r.current })
      if (r.error) return problem(422, { fieldErrors: r.fieldErrors })
      return HttpResponse.json(r.lead)
    })),
    http.get(`${API}/leads/:id/notes`, route(staffOrAdmin, ({ params, user }) =>
      store.findLead(user, params.id) ? HttpResponse.json(store.listNotes(params.id)) : problem(404))),
    http.post(`${API}/leads/:id/notes`, route(staffOrAdmin, async ({ request, params, user }) => {
      if (!store.findLead(user, params.id)) return problem(404)
      const { data, invalid } = parse(noteCreateSchema, await readJson(request))
      if (invalid) return invalid
      return HttpResponse.json(store.addNote(user, params.id, data.body), { status: 201 })
    })),
    http.get(`${API}/leads/:id/history`, route(staffOrAdmin, ({ params, user }) =>
      store.findLead(user, params.id) ? HttpResponse.json(store.history(params.id)) : problem(404))),

    // ---------- tenant and usage ----------
    http.get(`${API}/tenant`, route(['staff'], ({ user }) => {
      const t = store.staffTenant(user)
      return t ? HttpResponse.json(t) : problem(404)
    })),
    http.get(`${API}/usage`, route(staffOrAdmin, ({ request, user }) => {
      const { data, invalid } = parse(usageQuerySchema, query(request))
      if (invalid) return invalid
      if (data.businessId && !store.scope(user).includes(data.businessId)) return problem(404)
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
      if (r.error === 'conflict') return problem(409, { message: 'The account is already in that state.' })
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
    http.get(`${API}/admin/activity`, route(adminOnly, ({ request }) => {
      const q = query(request)
      return HttpResponse.json(store.listActivity({ level: q.level, tenantId: q.tenantId, page: Number(q.page) || 1 }))
    })),
  ]
}
