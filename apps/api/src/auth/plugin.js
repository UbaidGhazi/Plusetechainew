import cookiePlugin from '@fastify/cookie'
import { ROLE_HOMES, SPECIFIC_ERROR_CODES, SUBSCRIBER_ROLES, screensFor, unionScreens } from '@pulse/shared'
import { sendError } from '../errors.js'
import { createSessionStore, SESSION_MAX_MS, CHALLENGE_MS } from './sessions.js'

export const SESSION_COOKIE = 'pulse_session'
export const CHALLENGE_COOKIE = 'pulse_mfa'
const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/** Accounts whose people may sign in: live ones, and new ones still setting up (step 6). */
export const SIGN_IN_STATUSES = Object.freeze(['active', 'onboarding'])
export const SUSPENDED_MESSAGE = 'This account is suspended. Contact Deskavo support to restore access.'
const CSRF_MESSAGE = 'Your session could not be confirmed. Refresh the page and try again.'

/**
 * Session, role, business scope and CSRF checks for every /api route.
 *
 * Every route must declare who may call it in config.access, or the app refuses to start:
 *   'visitor'           anyone (landing form, sign-in steps, health)
 *   ['admin', ...]      signed-in roles (shared USER_ROLES); anyone else gets 401 (no session) or 403 (wrong role)
 *
 * A route may also set config.screen (an /app screen such as 'leads' or 'usage'). Then the
 * request only reaches businesses whose plan opens that screen for this person, and a person
 * with no such business gets 404, the same answer as a page that does not exist.
 *
 * For signed-in routes the request gets:
 *   request.user   { id, email, name, role }
 *   request.scope  { all: true } for admins, or { businessIds: [...] } (narrowed by config.screen)
 *   request.inScope(businessId)
 *
 * Writes (POST, PUT, PATCH, DELETE) must come from an allowed Origin when the browser sends one,
 * and signed-in writes must also carry the session's CSRF token in X-CSRF-Token.
 * Routes that other sites may post to (the inquiry form, later the widget) set config.crossSite.
 */
export function registerAuth(app, { db, secureCookies = false, allowedOrigins = [], now = () => Date.now() }) {
  const sessions = createSessionStore(db, now)
  app.decorate('sessions', sessions)
  app.register(cookiePlugin)
  app.decorateRequest('user', null)
  app.decorateRequest('scope', null)
  app.decorateRequest('inScope', null)
  app.decorateRequest('session', null)
  app.decorateRequest('businesses', null)

  const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: secureCookies, path: '/api' }
  app.decorateReply('setSessionCookie', function (name, token) {
    const maxAge = (name === SESSION_COOKIE ? SESSION_MAX_MS : CHALLENGE_MS) / 1000
    return this.setCookie(name, token, { ...cookieOptions, maxAge })
  })
  app.decorateReply('clearSessionCookie', function (name) {
    return this.clearCookie(name, cookieOptions)
  })

  app.addHook('onRoute', (route) => {
    if (route.url.startsWith('/api') && route.config?.access === undefined) {
      throw new Error(`${route.method} ${route.url} must declare config.access`)
    }
  })

  function originAllowed(request) {
    if (request.headers['sec-fetch-site'] === 'cross-site') return false
    const origin = request.headers.origin
    if (!origin) return true // not a browser request, or an old browser; signed-in writes still need the CSRF token
    if (allowedOrigins.includes(origin)) return true
    try {
      return new URL(origin).host === (request.headers['x-forwarded-host'] ?? request.headers.host)
    } catch {
      return false
    }
  }

  app.addHook('preHandler', async (request, reply) => {
    const config = request.routeOptions.config ?? {}
    const access = config.access
    if (access === undefined) return // 404 handler and other non-API routes

    const unsafe = UNSAFE.has(request.method)
    if (unsafe && !config.crossSite && !originAllowed(request)) {
      return reply.code(403).send({ error: { code: SPECIFIC_ERROR_CODES.csrfFailed, message: CSRF_MESSAGE } })
    }
    if (access === 'visitor') return

    const token = request.cookies[SESSION_COOKIE]
    const session = await sessions.find(token, 'session')
    if (!session) {
      if (token) reply.clearSessionCookie(SESSION_COOKIE)
      return sendError(reply, 401)
    }

    const businesses = await businessesFor(db, session)
    if (session.status !== 'active' || (session.role !== 'admin' && !businesses.some((b) => SIGN_IN_STATUSES.includes(b.tenantStatus)))) {
      await sessions.removeForUser(session.user_id)
      reply.clearSessionCookie(SESSION_COOKIE)
      return reply.code(403).send({ error: { code: SPECIFIC_ERROR_CODES.accountSuspended, message: SUSPENDED_MESSAGE } })
    }

    if (!access.includes(session.role)) return sendError(reply, 403)
    if (unsafe && request.headers['x-csrf-token'] !== session.csrf_token) {
      return reply.code(403).send({ error: { code: SPECIFIC_ERROR_CODES.csrfFailed, message: CSRF_MESSAGE } })
    }

    const admin = session.role === 'admin'
    const reachable = config.screen && !admin ? businesses.filter((b) => b.screens.includes(config.screen)) : businesses
    if (config.screen && !admin && reachable.length === 0) return sendError(reply, 404)

    request.user = { id: session.user_id, email: session.email, name: session.name, role: session.role, tenantId: session.tenant_id }
    request.session = { tokenHash: session.token_hash, csrfToken: session.csrf_token }
    request.businesses = businesses
    request.scope = admin ? { all: true } : { businessIds: reachable.map((b) => b.id) }
    request.inScope = (businessId) => request.scope.all || request.scope.businessIds.includes(businessId)
  })
}

/**
 * Businesses the user can see, each with the /app screens its plan opens for this person:
 *   admin           every business (no screens: admins work in /admin)
 *   lead_staff      their memberships in Pulse's own account (screens: leads)
 *   owner           every business in their tenant (Deskavo's own owner too: Deskavo uses its own product)
 *   business_staff  their memberships in their tenant
 */
export async function businessesFor(db, { user_id, role, tenant_id }) {
  const sql = `select b.id, b.name, b.time_zone as "timeZone", t.id as "tenantId", t.name as "tenantName",
                      t.status as "tenantStatus", s.plan_code as "planCode", s.closed_screens as "closedScreens",
                      array(select c.kind from channels c where c.business_id = b.id and c.kind = 'whatsapp') as "extraAgents"
                 from businesses b join tenants t on t.id = b.tenant_id
                 left join subscriptions s on s.business_id = b.id`
  const member = `join memberships m on m.business_id = b.id and m.user_id = $1`
  const queries = {
    admin: [`${sql} order by b.name`, []],
    lead_staff: [`${sql} ${member} where t.internal order by b.name`, [user_id]],
    owner: [`${sql} where b.tenant_id = $1 order by b.name`, [tenant_id]],
    business_staff: [`${sql} ${member} where b.tenant_id = $2 order by b.name`, [user_id, tenant_id]],
  }
  const [text, params] = queries[role] ?? [`${sql} where false`, []]
  const { rows } = await db.query(text, params)
  return rows.map((b) => ({
    ...b,
    // An account still setting up (step 6) has no /app screens yet: only the setup page.
    screens: role === 'lead_staff' ? ['leads'] : role === 'admin' || b.tenantStatus === 'onboarding' ? [] : screensFor(role, b.planCode ? b : null),
  }))
}

/** GET /api/me body (meSchema). home is where this role works; screens drive the /app sidebar. */
export function meBody(user, businesses) {
  const first = user.role === 'admin' || user.role === 'lead_staff' ? null : businesses[0]
  return {
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
    home: ROLE_HOMES[user.role],
    tenant: first ? { id: first.tenantId, name: first.tenantName, status: first.tenantStatus } : null,
    businesses: businesses.map(({ id, name, timeZone, planCode, screens }) => ({ id, name, timeZone, planCode: planCode ?? null, screens })),
    screens: SUBSCRIBER_ROLES.includes(user.role) ? unionScreens(businesses.map((b) => b.screens)) : [],
  }
}
