"""Our own passwords and authenticator codes. Neither passwords nor link tokens are stored or logged in the clear.

hash_password / check_password   scrypt, in the format the first server wrote: scrypt$N$salt$hash
totp / totp_ok                   RFC 6238 codes: SHA-1, 6 digits, 30 seconds, one step of clock drift either way
PasswordLinks                    one-time links to set a password (invitation or reset)
SignIn                           "is this really that person?"; sessions, roles and scope are decided elsewhere
"""

import asyncio
import base64
import hashlib
import hmac
import secrets
import struct
import unicodedata
from urllib.parse import quote

from ..activity import log_activity
from ..clock import iso
from .sessions import hash_token

N = 16384
MIN_LENGTH = 10
LINK_HOURS = {"invite": 72, "reset": 1}
_HOUR = 3_600_000
_BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"


async def _scrypt(password, salt, n, length):
    words = unicodedata.normalize("NFKC", password).encode()
    return await asyncio.to_thread(hashlib.scrypt, words, salt=salt, n=n, r=8, p=1, dklen=length, maxmem=64 * 1024 * 1024)


async def hash_password(password):
    salt = secrets.token_bytes(16)
    key = await _scrypt(password, salt, N, 64)
    return f"scrypt${N}${base64.b64encode(salt).decode()}${base64.b64encode(key).decode()}"


async def check_password(password, stored):
    """Without a stored password it still does the work, so the time taken does not tell whether the account exists."""
    if not stored:
        await _scrypt(password, b"nobody", N, 64)
        return False
    _, n, salt, expected = stored.split("$")
    expected = base64.b64decode(expected)
    return hmac.compare_digest(await _scrypt(password, base64.b64decode(salt), int(n), len(expected)), expected)


def totp(secret, time_ms):
    digest = hmac.digest(base64.b32decode(secret), struct.pack(">Q", int(time_ms // 30_000)), "sha1")
    [n] = struct.unpack_from(">I", digest, digest[-1] & 0xF)
    return f"{(n & 0x7FFFFFFF) % 1_000_000:06}"


def totp_ok(secret, code, time_ms):
    return any(hmac.compare_digest(totp(secret, time_ms + step * 30_000), code) for step in (-1, 0, 1))


class PasswordLinks:
    def __init__(self, db, now):
        self.db, self.now = db, now

    async def issue(self, user_id, purpose):
        """A new link's token. Earlier unused links of the same kind stop working."""
        token = secrets.token_urlsafe(32)
        async with self.db.transaction() as tx:
            await tx.query("update password_tokens set used_at = now() where user_id = $1 and purpose = $2 and used_at is null",
                           [user_id, purpose])
            await tx.query("insert into password_tokens (user_id, token_hash, purpose, expires_at) values ($1, $2, $3, $4)",
                           [user_id, hash_token(token), purpose, iso(self.now() + LINK_HOURS[purpose] * _HOUR)])
        return token

    async def find(self, token):
        """The person and purpose of a link that still works, or None."""
        rows = await self.db.query(
            """select t.purpose, u.email, u.name from password_tokens t join users u on u.id = t.user_id
                where t.token_hash = $1 and t.used_at is null and t.expires_at > $2 and u.status = 'active'""",
            [hash_token(token), iso(self.now())])
        return rows[0] if rows else None

    async def use(self, token, password):
        """Sets the password and spends the link, once. False when someone was faster."""
        hashed = await hash_password(password)
        async with self.db.transaction() as tx:
            rows = await tx.query(
                """update password_tokens set used_at = now() where token_hash = $1 and used_at is null and expires_at > $2
                   returning user_id, purpose""", [hash_token(token), iso(self.now())])
            if not rows:
                return False
            [link] = rows
            user = link["user_id"]
            [person] = await tx.query("update users set password_hash = $2, password_set_at = now() where id = $1 returning tenant_id",
                                      [user, hashed])
            await tx.query("update password_tokens set used_at = now() where user_id = $1 and used_at is null", [user])
            # Whoever was signed in with the old password is signed out.
            await tx.query("delete from auth_sessions where user_id = $1", [user])
            await log_activity(tx, "user.password_set", tenant_id=person["tenant_id"], actor_id=user, entity_type="user", entity_id=user,
                               via=link["purpose"])
        return True


class SignIn:
    """demo: (password, authenticator secret) for people who have none of their own yet; local development only.
    skip_codes: no code step for someone at this computer; local development only."""

    def __init__(self, db, now, demo=None, skip_codes=False):
        self.db, self.now, self.demo, self.skip_codes = db, now, demo, skip_codes

    async def password_ok(self, email, password):
        rows = await self.db.query("select password_hash from users where email = $1 and status = 'active'", [email])
        stored = rows[0]["password_hash"] if rows else None
        if self.demo and not stored:
            return hmac.compare_digest(password.encode(), self.demo[0].encode())
        return await check_password(password, stored)

    async def code_ok(self, email, code):
        rows = await self.db.query("select mfa_secret from users where email = $1 and status = 'active'", [email])
        secret = (rows[0]["mfa_secret"] if rows else None) or (self.demo and self.demo[1])
        return bool(secret) and totp_ok(secret, code, self.now())

    def new_secret(self, email):
        """What the person adds to their authenticator app: typed in, or opened as a link."""
        secret = "".join(_BASE32[b % 32] for b in secrets.token_bytes(32))
        return {"secret": secret,
                "uri": f"otpauth://totp/Deskavo:{quote(email, safe='')}?secret={secret}&issuer=Deskavo&digits=6&period=30"}

    async def confirm_secret(self, email, secret, code):
        if not totp_ok(secret, code, self.now()):
            return False
        await self.db.query("update users set mfa_secret = $2 where email = $1", [email, secret])
        return True
