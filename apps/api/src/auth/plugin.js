import cookiePlugin from '@fastify/cookie'
import { SPECIFIC_ERROR_CODES } from '@pulse/shared'
import { sendError } from '../errors.js'
import { createSessionStore, SESSION_MAX_MS, CHALLENGE_MS } from './sessions.js'

export const SESSION_COOKIE = 'pulse_session'
export const CHALLENGE_COOKIE = 'pulse_mfa'
const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export const SUSPENDED_MESSAGE = 'This account is suspended. Contact Deskavo support to restore access.'
const CSRF_MESSAGE = 'Your session could not be confirmed. Refresh the page and try again.'

/**
 * Session, role, business scope and CSRF checks for every /api route.
 *
 * Every route must declare who may call it in config.access, or the app refuses to start:
 *   'visitor'           anyone (landing form, sign-in steps, health)
 *   ['staff', 'admin']  signed-in roles; anyone else gets 401 (no session) or 403 (wrong role)
 *
 * For signed-in routes the request gets:
 *   request.user   { id, email, name, role }
 *   request.scope  { all: true } for admins, or { businessIds: [...] } from memberships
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
    if (session.status !== 'active' || (session.role !== 'admin' && !businesses.some((b) => b.tenantStatus === 'active'))) {
      await sessions.removeForUser(session.user_id)
      reply.clearSessionCookie(SESSION_COOKIE)
      return reply.code(403).send({ error: { code: SPECIFIC_ERROR_CODES.accountSuspended, message: SUSPENDED_MESSAGE } })
    }

    if (!access.includes(session.role)) return sendError(reply, 403)
    if (unsafe && request.headers['x-csrf-token'] !== session.csrf_token) {
      return reply.code(403).send({ error: { code: SPECIFIC_ERROR_CODES.csrfFailed, message: CSRF_MESSAGE } })
    }

    request.user = { id: session.user_id, email: session.email, name: session.name, role: session.role }
    request.session = { tokenHash: session.token_hash, csrfToken: session.csrf_token }
    request.businesses = businesses
    request.scope = session.role === 'admin' ? { all: true } : { businessIds: businesses.map((b) => b.id) }
    request.inScope = (businessId) => request.scope.all || request.scope.businessIds.includes(businessId)
  })
}

/** Businesses the user can see: all for admins, memberships for staff. */
export async function businessesFor(db, { user_id, role }) {
  const sql = `select b.id, b.name, b.time_zone as "timeZone", t.id as "tenantId", t.name as "tenantName", t.status as "tenantStatus"
                 from businesses b join tenants t on t.id = b.tenant_id`
  const { rows } =
    role === 'admin'
      ? await db.query(`${sql} order by b.name`)
      : await db.query(`${sql} join memberships m on m.business_id = b.id where m.user_id = $1 order by b.name`, [user_id])
  return rows
}

/** GET /api/me body (meSchema). */
export function meBody(user, businesses) {
  const first = user.role === 'admin' ? null : businesses[0]
  return {
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
    tenant: first ? { id: first.tenantId, name: first.tenantName, status: first.tenantStatus } : null,
    businesses: businesses.map(({ id, name, timeZone }) => ({ id, name, timeZone })),
  }
}
