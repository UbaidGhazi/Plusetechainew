import { fieldErrors, loginSchema, mfaSchema, resetRequestSchema, SPECIFIC_ERROR_CODES } from '@pulse/shared'
import { sendError } from '../errors.js'
import { SESSION_COOKIE, CHALLENGE_COOKIE, SUSPENDED_MESSAGE, businessesFor, meBody } from '../auth/plugin.js'

const WRONG_CREDENTIALS = 'That email and password do not match. Check them and try again.'
const WRONG_CODE = 'That code did not work. Enter the latest code from your authenticator app.'
const CHALLENGE_GONE = 'Your sign-in timed out. Enter your email and password again.'
const signedIn = ['staff', 'admin']

/**
 * Sign-in endpoints (spec 11, docs/api.md). The provider checks passwords and codes; this file
 * decides who may sign in and issues the session. Every wrong email or password gets the same
 * message, and "suspended" is only revealed after a correct password.
 */
export default async function authRoutes(app, { provider, rateLimit }) {
  const { db, sessions } = app

  const parse = (schema, body, reply) => {
    const parsed = schema.safeParse(body ?? {})
    if (!parsed.success) {
      sendError(reply, 422, { fieldErrors: fieldErrors(parsed.error) })
      return null
    }
    return parsed.data
  }

  const suspended = (reply) =>
    reply.code(403).send({ error: { code: SPECIFIC_ERROR_CODES.accountSuspended, message: SUSPENDED_MESSAGE } })

  async function startSession(request, reply, user) {
    await sessions.remove(request.cookies[SESSION_COOKIE]) // a new token on every sign-in
    const { token } = await sessions.create(user.id, 'session')
    await db.query('update users set last_sign_in_at = now() where id = $1', [user.id])
    reply.setSessionCookie(SESSION_COOKIE, token)
    const businesses = await businessesFor(db, { user_id: user.id, role: user.role })
    return meBody(user, businesses)
  }

  async function canSignIn(user) {
    if (user.status !== 'active') return false
    if (user.role === 'admin') return true
    const businesses = await businessesFor(db, { user_id: user.id, role: user.role })
    return businesses.some((b) => b.tenantStatus === 'active')
  }

  app.post('/api/auth/login', { config: { access: 'visitor', rateLimit } }, async (request, reply) => {
    const input = parse(loginSchema, request.body, reply)
    if (!input) return reply

    const verified = await provider.verifyPassword(input.email, input.password)
    const { rows } = verified
      ? await db.query(
          `select id, email, name, role, status from users
            where ($1::uuid is not null and auth_user_id = $1) or (auth_user_id is null and email = $2)
            limit 1`,
          [verified.authUserId, input.email],
        )
      : { rows: [] }
    const user = rows[0]
    if (!user) return sendError(reply, 401, { message: WRONG_CREDENTIALS })
    if (!(await canSignIn(user))) return suspended(reply)
    if (verified.authUserId) await db.query('update users set auth_user_id = $2 where id = $1 and auth_user_id is null', [user.id, verified.authUserId])
    // Local dev only: the dev provider (refused in production) can skip the code step (DEV_SKIP_MFA=true).
    if (provider.skipMfa) return startSession(request, reply, user)

    if (verified.mfa) {
      await sessions.remove(request.cookies[CHALLENGE_COOKIE])
      const { token } = await sessions.create(user.id, 'mfa_challenge', { providerState: verified.mfa.state })
      reply.setSessionCookie(CHALLENGE_COOKIE, token)
      return { mfaRequired: true }
    }
    return startSession(request, reply, user)
  })

  app.post('/api/auth/mfa', { config: { access: 'visitor', rateLimit } }, async (request, reply) => {
    const input = parse(mfaSchema, request.body, reply)
    if (!input) return reply

    const challenge = await sessions.find(request.cookies[CHALLENGE_COOKIE], 'mfa_challenge')
    if (!challenge) {
      reply.clearSessionCookie(CHALLENGE_COOKIE)
      return sendError(reply, 401, { message: CHALLENGE_GONE })
    }
    if (!(await provider.verifyMfa(challenge.provider_state, input.code))) {
      const canRetry = await sessions.failAttempt(challenge)
      if (!canRetry) reply.clearSessionCookie(CHALLENGE_COOKIE)
      return sendError(reply, 401, { message: canRetry ? WRONG_CODE : CHALLENGE_GONE })
    }

    await sessions.removeByHash(challenge.token_hash)
    reply.clearSessionCookie(CHALLENGE_COOKIE)
    const user = { id: challenge.user_id, email: challenge.email, name: challenge.name, role: challenge.role, status: challenge.status }
    if (!(await canSignIn(user))) return suspended(reply)
    return startSession(request, reply, user)
  })

  app.post('/api/auth/reset', { config: { access: 'visitor', rateLimit } }, async (request, reply) => {
    const input = parse(resetRequestSchema, request.body, reply)
    if (!input) return reply
    // Same answer whether or not the email exists, and it doesn't wait on the provider.
    provider.sendResetLink(input.email).catch((err) => request.log.error({ err }, 'reset link failed'))
    return reply.code(202).send()
  })

  app.post('/api/auth/logout', { config: { access: signedIn } }, async (request, reply) => {
    await sessions.removeByHash(request.session.tokenHash)
    reply.clearSessionCookie(SESSION_COOKIE)
    return reply.code(204).send()
  })

  app.get('/api/auth/csrf', { config: { access: signedIn } }, async (request) => ({ token: request.session.csrfToken }))

  app.get('/api/me', { config: { access: signedIn } }, async (request) => meBody(request.user, request.businesses))
}
