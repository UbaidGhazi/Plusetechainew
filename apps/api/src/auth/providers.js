import { timingSafeEqual } from 'node:crypto'
import { DEV_AUTH } from '@pulse/db'
import { verifyTotp } from './totp.js'

/**
 * Auth providers check passwords, MFA codes and send reset links. The API owns sessions,
 * roles and business scope; a provider only answers "is this really that person?".
 *
 * Interface:
 *   name
 *   verifyPassword(email, password) -> null | { authUserId, mfa: null | { state } }
 *   verifyMfa(state, code)          -> boolean
 *   sendResetLink(email)            -> void (must not reveal whether the email exists)
 */

/** Dev and test only: seeded users, one shared demo password, codes from a fixed secret. */
export function createDevAuthProvider({ log = () => {}, skipMfa = false } = {}) {
  const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
  return {
    name: 'dev',
    // Local dev only (DEV_SKIP_MFA=true): sign in without the 6-digit code step.
    skipMfa,
    async verifyPassword(email, password) {
      if (!same(String(password), DEV_AUTH.password)) return null
      // Any email passes the password step here; the API then requires a matching users row.
      return { authUserId: null, mfa: DEV_AUTH.mfaEmails.includes(email) ? { state: {} } : null }
    },
    async verifyMfa(state, code) {
      return verifyTotp(DEV_AUTH.totpSecret, code)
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
  return {
    name: 'supabase',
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

/** Picks the provider from the environment. The dev provider is refused in production. */
export function authProviderFromEnv(env, log) {
  if (env.SUPABASE_URL) {
    if (!env.SUPABASE_ANON_KEY) throw new Error('SUPABASE_ANON_KEY is required with SUPABASE_URL.')
    return createSupabaseAuthProvider({
      url: env.SUPABASE_URL.replace(/\/$/, ''),
      anonKey: env.SUPABASE_ANON_KEY,
      resetRedirectTo: env.PASSWORD_RESET_REDIRECT_URL,
    })
  }
  if (env.NODE_ENV === 'production' || env.DATABASE_URL) {
    throw new Error('SUPABASE_URL is required: the dev sign-in is only for local development and tests.')
  }
  return createDevAuthProvider({ log, skipMfa: env.DEV_SKIP_MFA === 'true' })
}
