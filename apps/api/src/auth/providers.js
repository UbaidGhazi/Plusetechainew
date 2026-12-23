import { timingSafeEqual } from 'node:crypto'
import { DEV_AUTH } from '@pulse/db'
import { verifyTotp } from './totp.js'
import { checkPassword, newTotpSecret } from './passwords.js'

/**
 * Auth providers check passwords, MFA codes and send reset links. The API owns sessions,
 * roles and business scope; a provider only answers "is this really that person?".
 *
 * Interface:
 *   name
 *   mfaStateInApi                   true when users.mfa_enabled decides whether to ask for a code
 *   verifyPassword(email, password) -> null | { authUserId, mfa: null | { state } }
 *   verifyMfa(state, code)          -> boolean
 *   startMfaSetup({ email })        -> { secret, uri, state }: what the person adds to their app
 *   confirmMfaSetup(state, code)    -> boolean
 *   resetMfa({ email, authUserId }) -> void: removes the person's MFA so they set it up again
 *   sendResetLink(email)            -> void (must not reveal whether the email exists)
 */

/** Standard otpauth:// link an authenticator app reads (typed in, or opened on the phone). */
export const otpauthUri = (email, secret) =>
  `otpauth://totp/Deskavo:${encodeURIComponent(email)}?secret=${secret}&issuer=Deskavo&digits=6&period=30`

/**
 * Dev and test only: seeded users, one shared demo password, codes from a fixed secret. Whether a
 * person uses MFA is users.mfa_enabled, so an admin can reset it and the person sets it up again.
 */
export function createDevAuthProvider({ log = () => {}, skipMfa = false } = {}) {
  const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
  return {
    name: 'dev',
    // Local dev only (DEV_SKIP_MFA=true): sign in without the 6-digit code step.
    skipMfa,
    mfaStateInApi: true,
    async verifyPassword(email, password) {
      if (!same(String(password), DEV_AUTH.password)) return null
      // Any email passes the password step here; the API then requires a matching users row.
      return { authUserId: null, mfa: { state: {} } }
    },
    async verifyMfa(state, code) {
      return verifyTotp(DEV_AUTH.totpSecret, code)
    },
    async startMfaSetup({ email }) {
      // Every dev account shares the demo secret, so seeded codes keep working after a reset.
      return { secret: DEV_AUTH.totpSecret, uri: otpauthUri(email, DEV_AUTH.totpSecret), state: {} }
    },
    async confirmMfaSetup(state, code) {
      return verifyTotp(DEV_AUTH.totpSecret, code)
    },
    async resetMfa() {
      // Nothing held here: clearing users.mfa_enabled is the reset.
    },
    async sendResetLink() {
      // No email is sent in dev, and the address is not logged (no personal data in logs).
      log('dev auth: password reset requested (no email sent in dev)')
    },
  }
}

/**
 * Supabase Auth over its REST API, called only from the server. The browser never talks to
 * Supabase. Not exercised by tests yet: it needs a Supabase project (plan Section 0).
 */
export function createSupabaseAuthProvider({ url, anonKey, resetRedirectTo, fetchImpl = fetch }) {
  const call = async (path, { token, body, method = 'POST' } = {}) => {
    const res = await fetchImpl(`${url}/auth/v1${path}`, {
      method,
      headers: { apikey: anonKey, 'Content-Type': 'application/json', Authorization: `Bearer ${token ?? anonKey}` },
      body: body ? JSON.stringify(body) : undefined,
    })
    return { ok: res.ok, status: res.status, data: await res.json().catch(() => null) }
  }
  const notYet = () => {
    throw new Error('MFA setup and reset through Supabase need its admin API; not built until a project exists.')
  }
  return {
    name: 'supabase',
    mfaStateInApi: false,
    startMfaSetup: notYet,
    confirmMfaSetup: notYet,
    resetMfa: notYet,
    async verifyPassword(email, password) {
      const res = await call('/token?grant_type=password', { body: { email, password } })
      if (!res.ok) {
        if (res.status >= 500) throw new Error(`Supabase sign-in failed with ${res.status}`)
        return null
      }
      const token = res.data.access_token
      const factor = res.data.user?.factors?.find((f) => f.factor_type === 'totp' && f.status === 'verified')
      if (!factor) return { authUserId: res.data.user.id, mfa: null }
      const challenge = await call(`/factors/${factor.id}/challenge`, { token })
      if (!challenge.ok) throw new Error(`Supabase MFA challenge failed with ${challenge.status}`)
      return {
        authUserId: res.data.user.id,
        mfa: { state: { token, factorId: factor.id, challengeId: challenge.data.id } },
      }
    },
    async verifyMfa({ token, factorId, challengeId }, code) {
      const res = await call(`/factors/${factorId}/verify`, { token, body: { challenge_id: challengeId, code } })
      return res.ok
    },
    async sendResetLink(email) {
      await call('/recover', { body: { email, ...(resetRedirectTo ? { redirect_to: resetRedirectTo } : {}) } })
    },
  }
}

/**
 * Our own passwords (auth/passwords.js): each person sets theirs from an invitation or reset link,
 * and has their own authenticator secret. devFallback (local development only, never in
 * production): someone with no password of their own yet signs in with the demo password and the
 * demo code, so the seeded accounts keep working. skipMfa: no code step for someone at this
 * computer (routes/auth.js, atThisComputer), also with a hosted database; never in production.
 */
export function createLocalAuthProvider({ db, sendReset = async () => {}, devFallback = false, skipMfa = false, log = () => {} }) {
  const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
  const person = async (email) =>
    (await db.query(`select password_hash, mfa_secret from users where email = $1 and status = 'active'`, [String(email).trim().toLowerCase()])).rows[0] ?? null
  return {
    name: devFallback ? 'local+dev' : 'local',
    skipMfa,
    mfaStateInApi: true,
    async verifyPassword(email, password) {
      const p = await person(email)
      if (p?.password_hash) return (await checkPassword(password, p.password_hash)) ? { authUserId: null, mfa: { state: { email } } } : null
      if (devFallback && same(String(password), DEV_AUTH.password)) return { authUserId: null, mfa: { state: { email } } }
      return null
    },
    async verifyMfa(state, code) {
      const p = await person(state?.email ?? '')
      const secret = p?.mfa_secret ?? (devFallback ? DEV_AUTH.totpSecret : null)
      return Boolean(secret) && verifyTotp(secret, code)
    },
    async startMfaSetup({ email }) {
      const secret = newTotpSecret()
      return { secret, uri: otpauthUri(email, secret), state: { email, secret } }
    },
    async confirmMfaSetup(state, code) {
      if (!state?.secret || !verifyTotp(state.secret, code)) return false
      await db.query(`update users set mfa_secret = $2 where email = $1`, [state.email, state.secret])
      return true
    },
    async resetMfa({ email }) {
      await db.query(`update users set mfa_secret = null where email = $1`, [email])
    },
    async sendResetLink(email) {
      const sent = await sendReset(email)
      if (!sent) log('password reset link not sent (unknown address, or no email sender)')
    },
  }
}

/**
 * Picks the provider from the environment: Supabase when SUPABASE_URL is set, else our own
 * passwords (with the demo-password fallback only in local development). Without db (tests that
 * build no server), the dev provider, refused in production.
 */
export function authProviderFromEnv(env, log, { db, sendReset } = {}) {
  if (env.SUPABASE_URL) {
    if (!env.SUPABASE_ANON_KEY) throw new Error('SUPABASE_ANON_KEY is required with SUPABASE_URL.')
    return createSupabaseAuthProvider({
      url: env.SUPABASE_URL.replace(/\/$/, ''),
      anonKey: env.SUPABASE_ANON_KEY,
      resetRedirectTo: env.PASSWORD_RESET_REDIRECT_URL,
    })
  }
  const production = env.NODE_ENV === 'production' || Boolean(env.DATABASE_URL)
  if (!db) {
    if (production) throw new Error('The sign-in needs the database: pass db to authProviderFromEnv.')
    return createDevAuthProvider({ log, skipMfa: env.DEV_SKIP_MFA === 'true' })
  }
  // Our own passwords; the demo-password fallback only in local development.
  return createLocalAuthProvider({ db, sendReset, devFallback: !production, skipMfa: env.DEV_SKIP_MFA === 'true' && env.NODE_ENV !== 'production', log })
}
