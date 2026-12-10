import { createHash, randomBytes } from 'node:crypto'

// Server-side sessions. The cookie holds a random token; the table holds only its hash.

export const SESSION_IDLE_MS = 30 * 60_000 // signed out after 30 minutes without a request
export const SESSION_MAX_MS = 12 * 60 * 60_000 // and after 12 hours in any case
export const CHALLENGE_MS = 5 * 60_000 // time to enter the MFA code
export const MAX_MFA_ATTEMPTS = 5
const TOUCH_EVERY_MS = 60_000 // write last_seen_at at most once a minute

const hashToken = (token) => createHash('sha256').update(token).digest('hex')
const newToken = () => randomBytes(32).toString('base64url')

export function createSessionStore(db, now = () => Date.now()) {
  const iso = (ms) => new Date(ms).toISOString()

  async function create(userId, kind, { providerState = {} } = {}) {
    const token = newToken()
    const t = now()
    const csrfToken = kind === 'session' ? newToken() : null
    const ttl = kind === 'session' ? SESSION_MAX_MS : CHALLENGE_MS
    await db.query(
      `insert into auth_sessions (token_hash, kind, user_id, csrf_token, provider_state, created_at, last_seen_at, expires_at)
       values ($1, $2, $3, $4, $5, $6, $6, $7)`,
      [hashToken(token), kind, userId, csrfToken, JSON.stringify(providerState), iso(t), iso(t + ttl)],
    )
    return { token, csrfToken }
  }

  /** The live session or challenge for this token, with its user; null if missing or expired. */
  async function find(token, kind) {
    if (!token) return null
    const { rows } = await db.query(
      `select s.token_hash, s.user_id, s.csrf_token, s.provider_state, s.attempts, s.last_seen_at, s.expires_at,
              u.email, u.name, u.role, u.status, u.tenant_id
         from auth_sessions s join users u on u.id = s.user_id
        where s.token_hash = $1 and s.kind = $2`,
      [hashToken(token), kind],
    )
    const row = rows[0]
    if (!row) return null
    const t = now()
    const expired =
      new Date(row.expires_at).getTime() <= t ||
      (kind === 'session' && new Date(row.last_seen_at).getTime() + SESSION_IDLE_MS <= t)
    if (expired) {
      await db.query('delete from auth_sessions where token_hash = $1', [row.token_hash])
      return null
    }
    if (kind === 'session' && t - new Date(row.last_seen_at).getTime() >= TOUCH_EVERY_MS) {
      await db.query('update auth_sessions set last_seen_at = $2 where token_hash = $1', [row.token_hash, iso(t)])
    }
    return row
  }

  /** Counts a wrong MFA code; returns false once the challenge has used up its attempts. */
  async function failAttempt(row) {
    const { rows } = await db.query(
      'update auth_sessions set attempts = attempts + 1 where token_hash = $1 returning attempts',
      [row.token_hash],
    )
    if ((rows[0]?.attempts ?? MAX_MFA_ATTEMPTS) >= MAX_MFA_ATTEMPTS) {
      await removeByHash(row.token_hash)
      return false
    }
    return true
  }

  const removeByHash = (h) => db.query('delete from auth_sessions where token_hash = $1', [h])
  const remove = (token) => (token ? removeByHash(hashToken(token)) : null)
  const removeForUser = (userId) => db.query('delete from auth_sessions where user_id = $1', [userId])
  const removeExpired = () =>
    db.query(
      `delete from auth_sessions where expires_at <= $1 or (kind = 'session' and last_seen_at <= $2)`,
      [iso(now()), iso(now() - SESSION_IDLE_MS)],
    )

  return { create, find, failAttempt, remove, removeByHash, removeForUser, removeExpired }
}
