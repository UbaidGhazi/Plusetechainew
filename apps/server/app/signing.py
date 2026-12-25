"""Signed events from our own gateways. The sender signs the exact body it posts:

  x-pulse-wa-signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">

Old signatures are refused, so a captured event cannot be replayed later.
"""

import hashlib
import hmac
import re

TOLERANCE_SECONDS = 300


def _hmac(secret, t, body: bytes):
    return hmac.new(secret.encode(), f"{t}.".encode() + body, hashlib.sha256).hexdigest()


def sign_event(secret, body: bytes, now):
    t = now // 1000
    return f"t={t},v1={_hmac(secret, t, body)}"


def signature_ok(secret, body: bytes, header, now) -> bool:
    parts = dict(p.strip().split("=", 1) for p in (header or "").split(",") if "=" in p)
    t, given = parts.get("t", ""), parts.get("v1", "")
    if not re.fullmatch(r"[0-9]{1,12}", t) or not re.fullmatch(r"[0-9a-f]{64}", given):
        return False
    return abs(now / 1000 - int(t)) <= TOLERANCE_SECONDS and hmac.compare_digest(_hmac(secret, t, body), given)
