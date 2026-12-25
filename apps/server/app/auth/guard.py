"""Session, role, business scope, CSRF and rate checks for every /api route.

Every route says who may call it, or the server refuses to start (check_routes):

    @router.get("/api/leads")
    async def leads(caller: Annotated[Caller, guard("owner", "business_staff", screen="leads")]): ...

    guard("visitor")            anyone (landing form, sign-in steps, health)
    guard("admin", ...)         signed-in roles: 401 without a session, 403 with the wrong role
    screen="leads"              only businesses whose plan opens that /app screen; none -> 404
    cross_site=True             other sites may post here (the inquiry form, the widget)
    rate=Rate(30, 60)           at most 30 requests per address in 60 seconds
    max_bytes=8192              the largest body

Writes must come from an allowed Origin when the browser sends one, and signed-in writes must also
carry the session's CSRF token in X-CSRF-Token.
"""

import hmac
from dataclasses import dataclass, field
from urllib.parse import urlsplit

from fastapi import Depends, Request
from starlette.routing import WebSocketRoute

from ..errors import SPECIFIC, ApiError
from ..shared import DATA, screens_for, union_screens
from .sessions import CHALLENGE_MS, SESSION_MAX_MS

SESSION_COOKIE = "pulse_session"
CHALLENGE_COOKIE = "pulse_mfa"
UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}
SIGN_IN_STATUSES = ("active", "onboarding")
SUSPENDED_MESSAGE = "This account is suspended. Contact Deskavo support to restore access."
CSRF_MESSAGE = "Your session could not be confirmed. Refresh the page and try again."
DEFAULT_MAX_BYTES = 1024 * 1024


@dataclass(frozen=True)
class Rate:
    max: int
    seconds: float


@dataclass
class Caller:
    user: dict | None = None
    businesses: list = field(default_factory=list)
    business_ids: list | None = None  # None: every business (admins)
    token_hash: str | None = None
    csrf_token: str | None = None

    def in_scope(self, business_id) -> bool:
        return self.business_ids is None or business_id in self.business_ids


class RateLimiter:
    """Counts requests per route and address in a fixed window. In memory: one server process."""

    def __init__(self, now):
        self.now, self.seen = now, {}

    def allow(self, key, rate: Rate) -> bool:
        t = self.now()
        if len(self.seen) > 10_000:
            self.seen = {k: v for k, v in self.seen.items() if v[0] > t}
        ends, count = self.seen.get(key, (0, 0))
        if ends <= t:
            ends, count = t + rate.seconds * 1000, 0
        self.seen[key] = (ends, count + 1)
        return count < rate.max


def client_address(request: Request) -> str:
    """The visitor's address: behind our proxy, the one the proxy added last, never one the visitor sent."""
    peer = request.client.host if request.client else ""
    hops = request.app.state.trust_proxy
    if not hops:
        return peer
    chain = [a.strip() for a in ",".join(request.headers.getlist("x-forwarded-for")).split(",") if a.strip()] + [peer]
    return chain[max(0, len(chain) - 1 - hops)]


def _origin_allowed(request: Request) -> bool:
    if request.headers.get("sec-fetch-site") == "cross-site":
        return False
    origin = request.headers.get("origin")
    if not origin or origin in request.app.state.allowed_origins:
        return True  # no Origin: not a browser, or an old one; signed-in writes still need the CSRF token
    host = urlsplit(origin).netloc
    return bool(host) and host == request.headers.get("x-forwarded-host", request.headers.get("host"))


def _csrf_error():
    return ApiError(403, code=SPECIFIC["csrfFailed"], message=CSRF_MESSAGE)


def guard(*access, screen=None, cross_site=False, rate: Rate | str | None = None, max_bytes=DEFAULT_MAX_BYTES):
    """rate may be a name in app.state.rates, so tests and settings can change it."""

    async def check(request: Request) -> Caller:
        state = request.app.state
        limit = state.rates[rate] if isinstance(rate, str) else rate
        if limit and not state.limiter.allow((request.scope["route"].path, client_address(request)), limit):
            raise ApiError(429)
        unsafe = request.method in UNSAFE
        if unsafe:
            await _read_body(request, max_bytes)
            if not cross_site and not _origin_allowed(request):
                raise _csrf_error()
        if access == ("visitor",):
            return Caller()

        token = request.cookies.get(SESSION_COOKIE)
        session = await state.sessions.find(token, "session")
        if not session:
            raise ApiError(401, clear_cookie=SESSION_COOKIE if token else None)
        role = session["role"]
        businesses = await businesses_for(state.db, session)
        open_account = role == "admin" or any(b["tenantStatus"] in SIGN_IN_STATUSES for b in businesses)
        if session["status"] != "active" or not open_account:
            await state.sessions.remove_for_user(session["user_id"])
            raise ApiError(403, clear_cookie=SESSION_COOKIE, code=SPECIFIC["accountSuspended"], message=SUSPENDED_MESSAGE)
        if role not in access:
            raise ApiError(403)
        if unsafe and not hmac.compare_digest(request.headers.get("x-csrf-token", "").encode(), session["csrf_token"].encode()):
            raise _csrf_error()

        admin = role == "admin"
        reachable = [b for b in businesses if screen in b["screens"]] if screen and not admin else businesses
        if screen and not admin and not reachable:
            raise ApiError(404)
        return Caller(
            user={"id": session["user_id"], "email": session["email"], "name": session["name"], "role": role,
                  "tenantId": session["tenant_id"]},
            businesses=businesses,
            business_ids=None if admin else [b["id"] for b in reachable],
            token_hash=session["token_hash"],
            csrf_token=session["csrf_token"],
        )

    check.deskavo_access = access
    return Depends(check)


async def _read_body(request: Request, max_bytes: int):
    # FastAPI has already read a body that a route declares; LimitBody (main.py) stops anything huge before that.
    length = request.headers.get("content-length", "")
    if (length.isdigit() and int(length) > max_bytes) or len(await request.body()) > max_bytes:
        raise ApiError(413)


def all_routes(router):
    """Every route, also those of included routers (FastAPI keeps each included router as one entry)."""
    for route in router.routes:
        if included := getattr(route, "original_router", None):
            yield from all_routes(included)
        else:
            yield route


def check_routes(app):
    """No /api route without a guard. The one web socket, the call audio, checks its own signed token."""
    for route in all_routes(app):
        path = getattr(route, "path", None)
        if path is None:
            raise RuntimeError(f"cannot check {type(route).__name__}")
        if isinstance(route, WebSocketRoute) or not path.startswith("/api"):
            continue
        dependant = getattr(route, "dependant", None)
        if not dependant or not any(getattr(d.call, "deskavo_access", None) for d in dependant.dependencies):
            raise RuntimeError(f"{path} must declare guard(...)")


async def businesses_for(db, session):
    """Businesses the user can see, each with the /app screens its plan opens for this person.

    admin: every business. lead_staff: their memberships in Deskavo's own account. owner: every
    business in their account. business_staff: their memberships in their account.
    """
    sql = """select b.id, b.name, b.time_zone as "timeZone", t.id as "tenantId", t.name as "tenantName",
                    t.status as "tenantStatus", s.plan_code as "planCode", s.closed_screens as "closedScreens",
                    array(select c.kind from channels c where c.business_id = b.id and c.kind = 'whatsapp') as "extraAgents"
               from businesses b join tenants t on t.id = b.tenant_id
               left join subscriptions s on s.business_id = b.id"""
    member = "join memberships m on m.business_id = b.id and m.user_id = $1"
    role, user, tenant = session["role"], session["user_id"], session["tenant_id"]
    text, params = {
        "admin": (f"{sql} order by b.name", []),
        "lead_staff": (f"{sql} {member} where t.internal order by b.name", [user]),
        "owner": (f"{sql} where b.tenant_id = $1 order by b.name", [tenant]),
        "business_staff": (f"{sql} {member} where b.tenant_id = $2 order by b.name", [user, tenant]),
    }.get(role, (f"{sql} where false", []))
    rows = await db.query(text, params)
    for b in rows:
        if role == "lead_staff":
            b["screens"] = ["leads"]
        elif role == "admin" or b["tenantStatus"] == "onboarding":
            b["screens"] = []
        else:
            b["screens"] = screens_for(role, b if b["planCode"] else None)
    return rows


def me_body(user, businesses):
    """GET /api/me. home is where this role works; screens drive the /app sidebar."""
    first = None if user["role"] in ("admin", "lead_staff") or not businesses else businesses[0]
    return {
        "user": {k: user[k] for k in ("id", "name", "email", "role")},
        "home": DATA["ROLE_HOMES"][user["role"]],
        "tenant": {"id": first["tenantId"], "name": first["tenantName"], "status": first["tenantStatus"]} if first else None,
        "businesses": [{k: b[k] for k in ("id", "name", "timeZone", "planCode", "screens")} for b in businesses],
        "screens": union_screens(b["screens"] for b in businesses) if user["role"] in DATA["SUBSCRIBER_ROLES"] else [],
    }


def set_cookie(response, name, token, secure):
    max_age = (SESSION_MAX_MS if name == SESSION_COOKIE else CHALLENGE_MS) // 1000
    response.set_cookie(name, token, max_age=max_age, path="/api", secure=secure, httponly=True, samesite="lax")


def clear_cookie(response, name, secure):
    response.delete_cookie(name, path="/api", secure=secure, httponly=True, samesite="lax")
