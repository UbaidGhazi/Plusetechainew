import { fieldErrors, loginSchema, mfaSchema, resetRequestSchema, MFA_REQUIRED_ROLES, SIGN_IN_PORTALS, SPECIFIC_ERROR_CODES, USER_ROLES } from '@pulse/shared'
import { sendError } from '../errors.js'
import { MIN_PASSWORD_LENGTH } from '../auth/passwords.js'
import { SESSION_COOKIE, CHALLENGE_COOKIE, SIGN_IN_STATUSES, SUSPENDED_MESSAGE, businessesFor, meBody } from '../auth/plugin.js'

const WRONG_CREDENTIALS = 'That email and password do not match. Check them and try again.'
const WRONG_CODE = 'That code did not work. Enter the latest code from your authenticator app.'
const CHALLENGE_GONE = 'Your sign-in timed out. Enter your email and password again.'
const SETUP_FAILED = 'That code did not work. Check the time on your phone and enter the latest code.'
const ALREADY_ON = 'Two-step sign-in is already on for this account.'
const WRONG_PORTAL = {
  owner: 'This is a business account. Sign in on the Business tab.',
  business_staff: 'This is a business account. Sign in on the Business tab.',
  lead_staff: 'This is a lead staff account. Sign in on the Lead staff tab.',
  admin: 'This is an admin account. Sign in on the Admin tab.',
  default: 'This account cannot sign in here.',
}
const LINK_GONE = 'This link has expired or was already used. Ask for a new one: use "Forgot your password?" on the sign-in page.'
const signedIn = USER_ROLES

/** The request was made to localhost, and no proxy or tunnel passed it on. */
function atThisComputer(request) {
  const { host = '', ...headers } = request.headers
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) && !['x-forwarded-for', 'x-forwarded-host', 'forwarded', 'cf-connecting-ip', 'cf-ray'].some((h) => headers[h])
}

/**
 * Sign-in endpoints (spec 11, docs/api.md). One form for every role: the provider checks passwords
 * and codes; this file decides who may sign in and issues the session, and /api/me then says which
 * home (/admin, /leads or /app) the role works in. Every wrong email or password gets the same
 * message; "suspended" and "MFA not set up" are only revealed after a correct password.
 * Admins and lead staff must pass MFA (MFA_REQUIRED_ROLES): one without it sets it up during sign-in
 * (first sign-in, or after an admin reset it). Owners and business staff may turn it on in Settings.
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
    const businesses = await businessesFor(db, { user_id: user.id, role: user.role, tenant_id: user.tenant_id })
    return meBody(user, businesses)
  }

  const logMfaOn = (user) =>
    db.query(
      `insert into activity_log (tenant_id, actor_id, action, entity_type, entity_id) values ($1, $2, 'user.mfa_enabled', 'user', $2)`,
      [user.tenant_id ?? null, user.id],
    )

  /** Starts an MFA setup challenge: the secret goes to the person once, never into a log. */
  async function startSetup(request, reply, user) {
    const setup = await provider.startMfaSetup({ email: user.email })
    await sessions.remove(request.cookies[CHALLENGE_COOKIE])
    const { token } = await sessions.create(user.id, 'mfa_setup', { providerState: setup.state })
    reply.setSessionCookie(CHALLENGE_COOKIE, token)
    reply.header('Cache-Control', 'no-store')
    return { secret: setup.secret, uri: setup.uri }
  }

  /** Checks the code against a setup challenge; on success MFA is on for that person. */
  async function finishSetup(request, reply, code, { userId = null } = {}) {
    const setup = await sessions.find(request.cookies[CHALLENGE_COOKIE], 'mfa_setup')
    if (!setup || (userId && setup.user_id !== userId)) {
      reply.clearSessionCookie(CHALLENGE_COOKIE)
      return { error: () => sendError(reply, 401, { message: CHALLENGE_GONE }) }
    }
    if (!(await provider.confirmMfaSetup(setup.provider_state, code))) {
      const canRetry = await sessions.failAttempt(setup)
      if (!canRetry) reply.clearSessionCookie(CHALLENGE_COOKIE)
      return { error: () => sendError(reply, canRetry ? 422 : 401, canRetry ? { fieldErrors: { code: [SETUP_FAILED] } } : { message: CHALLENGE_GONE }) }
    }
    await sessions.removeByHash(setup.token_hash)
    reply.clearSessionCookie(CHALLENGE_COOKIE)
    await db.query('update users set mfa_enabled = true where id = $1', [setup.user_id])
    const user = { id: setup.user_id, email: setup.email, name: setup.name, role: setup.role, status: setup.status, tenant_id: setup.tenant_id }
    await logMfaOn(user)
    return { user }
  }

  async function canSignIn(user) {
    if (user.status !== 'active') return false
    if (user.role === 'admin') return true
    const businesses = await businessesFor(db, { user_id: user.id, role: user.role, tenant_id: user.tenant_id })
    return businesses.some((b) => SIGN_IN_STATUSES.includes(b.tenantStatus))
  }

  app.post('/api/auth/login', { config: { access: 'visitor', rateLimit } }, async (request, reply) => {
    const input = parse(loginSchema, request.body, reply)
    if (!input) return reply

    const verified = await provider.verifyPassword(input.email, input.password)
    const { rows } = verified
      ? await db.query(
          `select id, email, name, role, status, tenant_id, mfa_enabled from users
            where ($1::uuid is not null and auth_user_id = $1) or (auth_user_id is null and email = $2)
            limit 1`,
          [verified.authUserId, input.email],
        )
      : { rows: [] }
    const user = rows[0]
    if (!user) return sendError(reply, 401, { message: WRONG_CREDENTIALS })
    // Each sign-in tab lets in only its own roles: a business owner cannot use the Admin tab.
    // Said only after a correct password, like "suspended", so it reveals nothing to a guesser.
    if (input.portal && !SIGN_IN_PORTALS[input.portal].includes(user.role)) {
      return sendError(reply, 403, { message: WRONG_PORTAL[user.role] ?? WRONG_PORTAL.default })
    }
    if (!(await canSignIn(user))) return suspended(reply)
    if (verified.authUserId) await db.query('update users set auth_user_id = $2 where id = $1 and auth_user_id is null', [user.id, verified.authUserId])
    // DEV_SKIP_MFA=true (refused in production): no code step at this computer. Through the phone
    // agent's tunnel, or any other address, the code is still asked for.
    if (provider.skipMfa && atThisComputer(request)) return startSession(request, reply, user)
    // Dev sign-in: users.mfa_enabled decides. Supabase: a verified factor decides, mirrored here.
    const mfaOn = provider.mfaStateInApi ? user.mfa_enabled : Boolean(verified.mfa)
    if (!provider.mfaStateInApi && mfaOn !== user.mfa_enabled) await db.query('update users set mfa_enabled = $2 where id = $1', [user.id, mfaOn])

    if (!mfaOn && MFA_REQUIRED_ROLES.includes(user.role)) {
      return { mfaSetup: await startSetup(request, reply, user) }
    }

    if (mfaOn) {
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
    const user = { id: challenge.user_id, email: challenge.email, name: challenge.name, role: challenge.role, status: challenge.status, tenant_id: challenge.tenant_id }
    if (!(await canSignIn(user))) return suspended(reply)
    return startSession(request, reply, user)
  })

  // Sign-in for someone who must use MFA and has none: confirm the first code, then signed in.
  app.post('/api/auth/mfa/setup', { config: { access: 'visitor', rateLimit } }, async (request, reply) => {
    const input = parse(mfaSchema, request.body, reply)
    if (!input) return reply
    const done = await finishSetup(request, reply, input.code)
    if (done.error) return done.error()
    if (!(await canSignIn(done.user))) return suspended(reply)
    return startSession(request, reply, done.user)
  })

  // Settings: a signed-in person turns MFA on (offered to owners and staff; required for the rest).
  app.post('/api/auth/mfa/enroll', { config: { access: signedIn, rateLimit } }, async (request, reply) => {
    const { rows } = await db.query('select mfa_enabled from users where id = $1', [request.user.id])
    if (rows[0]?.mfa_enabled) return sendError(reply, 409, { message: ALREADY_ON })
    return startSetup(request, reply, { id: request.user.id, email: request.user.email })
  })
  app.post('/api/auth/mfa/enroll/confirm', { config: { access: signedIn, rateLimit } }, async (request, reply) => {
    const input = parse(mfaSchema, request.body, reply)
    if (!input) return reply
    const done = await finishSetup(request, reply, input.code, { userId: request.user.id })
    if (done.error) return done.error()
    return { mfaEnabled: true }
  })

  // The page an invitation or reset email links to: is the link still good, and whose is it.
  app.get('/api/auth/password', { config: { access: 'visitor', rateLimit } }, async (request, reply) => {
    const link = await app.passwordLinks.find(String(request.query?.token ?? ''))
    if (!link || link.status !== 'active') return sendError(reply, 404, { message: LINK_GONE })
    reply.header('Cache-Control', 'no-store')
    return { purpose: link.purpose, name: link.name, email: link.email }
  })

  // Sets the password from that link, once. The person then signs in as usual.
  app.post('/api/auth/password', { config: { access: 'visitor', rateLimit } }, async (request, reply) => {
    const token = typeof request.body?.token === 'string' ? request.body.token : ''
    const password = typeof request.body?.password === 'string' ? request.body.password : ''
    if (password.length < MIN_PASSWORD_LENGTH || password.length > 200) {
      return sendError(reply, 422, { fieldErrors: { password: [`Use at least ${MIN_PASSWORD_LENGTH} characters.`] } })
    }
    const link = await app.passwordLinks.find(token)
    if (!link || link.status !== 'active') return sendError(reply, 404, { message: LINK_GONE })
    if (password.toLowerCase().includes(link.email.split('@')[0].toLowerCase()) && link.email.split('@')[0].length >= 4) {
      return sendError(reply, 422, { fieldErrors: { password: ['Choose a password that does not contain your email name.'] } })
    }
    const done = await app.passwordLinks.use(token, password)
    if (!done) return sendError(reply, 404, { message: LINK_GONE })
    return reply.code(204).send()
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
