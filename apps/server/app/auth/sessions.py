"""Server-side sessions. The cookie holds a random token; the table holds only its hash."""

import hashlib
import json
import secrets

from ..clock import iso, ms

SESSION_IDLE_MS = 30 * 60_000  # signed out after 30 minutes without a request
SESSION_MAX_MS = 12 * 60 * 60_000  # and after 12 hours in any case
CHALLENGE_MS = 5 * 60_000  # time to enter the MFA code
MAX_MFA_ATTEMPTS = 5
TOUCH_EVERY_MS = 60_000  # write last_seen_at at most once a minute


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class Sessions:
    def __init__(self, db, now):
        self.db, self.now = db, now

    async def create(self, user_id, kind, provider_state=None):
        token = secrets.token_urlsafe(32)
        csrf = secrets.token_urlsafe(32) if kind == "session" else None
        t = self.now()
        ttl = SESSION_MAX_MS if kind == "session" else CHALLENGE_MS
        await self.db.query(
            """insert into auth_sessions (token_hash, kind, user_id, csrf_token, provider_state, created_at, last_seen_at, expires_at)
               values ($1, $2, $3, $4, $5, $6, $6, $7)""",
            [hash_token(token), kind, user_id, csrf, json.dumps(provider_state or {}), iso(t), iso(t + ttl)],
        )
        return token, csrf

    async def find(self, token, kind):
        """The live session or challenge for this token, with its user; None if missing or expired."""
        if not token:
            return None
        rows = await self.db.query(
            """select s.token_hash, s.user_id, s.csrf_token, s.provider_state, s.attempts, s.last_seen_at, s.expires_at,
                      u.email, u.name, u.role, u.status, u.tenant_id
                 from auth_sessions s join users u on u.id = s.user_id
                where s.token_hash = $1 and s.kind = $2""",
            [hash_token(token), kind],
        )
        if not rows:
            return None
        row, t = rows[0], self.now()
        seen = ms(row["last_seen_at"])
        if ms(row["expires_at"]) <= t or (kind == "session" and seen + SESSION_IDLE_MS <= t):
            await self.remove_by_hash(row["token_hash"])
            return None
        if kind == "session" and t - seen >= TOUCH_EVERY_MS:
            await self.db.query("update auth_sessions set last_seen_at = $2 where token_hash = $1", [row["token_hash"], iso(t)])
        return row

    async def fail_attempt(self, row) -> bool:
        """Counts a wrong MFA code; False once the challenge has used up its attempts."""
        rows = await self.db.query(
            "update auth_sessions set attempts = attempts + 1 where token_hash = $1 returning attempts", [row["token_hash"]]
        )
        if not rows or rows[0]["attempts"] >= MAX_MFA_ATTEMPTS:
            await self.remove_by_hash(row["token_hash"])
            return False
        return True

    async def remove_by_hash(self, token_hash):
        await self.db.query("delete from auth_sessions where token_hash = $1", [token_hash])

    async def remove(self, token):
        if token:
            await self.remove_by_hash(hash_token(token))

    async def remove_for_user(self, user_id):
        await self.db.query("delete from auth_sessions where user_id = $1", [user_id])

    async def remove_expired(self):
        await self.db.query(
            "delete from auth_sessions where expires_at <= $1 or (kind = 'session' and last_seen_at <= $2)",
            [iso(self.now()), iso(self.now() - SESSION_IDLE_MS)],
        )
