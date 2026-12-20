import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

// Our own passwords: scrypt hashes, and one-time links to set them (invitation or reset).
// Neither passwords nor link tokens are stored or logged in the clear.

const scrypt = promisify(scryptCb)
const N = 16384
const KEY_LEN = 64
export const MIN_PASSWORD_LENGTH = 10
export const LINK_HOURS = { invite: 72, reset: 1 }

export async function hashPassword(password) {
  const salt = randomBytes(16)
  const key = await scrypt(String(password).normalize('NFKC'), salt, KEY_LEN, { N })
  return `scrypt$${N}$${salt.toString('base64')}$${key.toString('base64')}`
}

export async function checkPassword(password, stored) {
  const [kind, n, salt, hash] = String(stored ?? '').split('$')
  if (kind !== 'scrypt' || !salt || !hash) return false
  const expected = Buffer.from(hash, 'base64')
  const key = await scrypt(String(password).normalize('NFKC'), Buffer.from(salt, 'base64'), expected.length, { N: Number(n) })
  return timingSafeEqual(key, expected)
}

/** A new authenticator secret (base32, 160 bits). */
export function newTotpSecret() {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  return Array.from(randomBytes(32), (b) => alphabet[b % 32]).join('')
}

const tokenHash = (token) => createHash('sha256').update(String(token)).digest('hex')

/** One-time links: issue one (earlier unused links of the same kind stop working), use one. */
export function createPasswordLinks({ db, now = () => Date.now() }) {
  return {
    async issue(q, userId, purpose) {
      const token = randomBytes(32).toString('base64url')
      await q.query(`update password_tokens set used_at = now() where user_id = $1 and purpose = $2 and used_at is null`, [userId, purpose])
      await q.query(`insert into password_tokens (user_id, token_hash, purpose, expires_at) values ($1, $2, $3, $4)`, [
        userId,
        tokenHash(token),
        purpose,
        new Date(now() + LINK_HOURS[purpose] * 3600_000),
      ])
      return token
    },
    /** The link's person and purpose, if it is unused and not expired. */
    async find(token) {
      const { rows: [t] } = await db.query(
        `select t.id, t.user_id as "userId", t.purpose, u.email, u.name, u.status
           from password_tokens t join users u on u.id = t.user_id
          where t.token_hash = $1 and t.used_at is null and t.expires_at > $2`,
        [tokenHash(token), new Date(now())],
      )
      return t ?? null
    },
    /** Sets the password and spends the link, once (a second use finds nothing). */
    async use(token, password) {
      const hash = await hashPassword(password)
      return db.transaction(async (tx) => {
        const { rows: [t] } = await tx.query(
          `update password_tokens set used_at = now()
            where token_hash = $1 and used_at is null and expires_at > $2
            returning user_id as "userId", purpose`,
          [tokenHash(token), new Date(now())],
        )
        if (!t) return null
        await tx.query(`update users set password_hash = $2, password_set_at = now() where id = $1`, [t.userId, hash])
        await tx.query(`update password_tokens set used_at = now() where user_id = $1 and used_at is null`, [t.userId])
        const { rows: [u] } = await tx.query('select tenant_id from users where id = $1', [t.userId])
        await tx.query(
          `insert into activity_log (tenant_id, actor_id, action, entity_type, entity_id, details) values ($1, $2, 'user.password_set', 'user', $2, $3)`,
          [u?.tenant_id ?? null, t.userId, JSON.stringify({ via: t.purpose })],
        )
        return t
      })
    },
  }
}
