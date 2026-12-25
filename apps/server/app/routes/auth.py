"""Sign-in (docs/api.md). One form for every role: this file decides who may sign in and issues the session, and
/api/me then says which home the role works in. Every wrong email or password gets the same message; "suspended"
and "wrong tab" are only said after a correct password. Admins and lead staff must use a code from an authenticator
app: someone without one sets it up during sign-in. Owners and business staff may turn it on in Settings.

Cookies: pulse_session (signed in), pulse_mfa (between the password and the code).
"""

import re
from typing import Annotated

from fastapi import APIRouter, Request, Response
from pydantic import AfterValidator, BaseModel, Field

from .. import background
from ..activity import log_activity
from ..auth.guard import (
    CHALLENGE_COOKIE,
    SESSION_COOKIE,
    SIGN_IN_STATUSES,
    SUSPENDED_MESSAGE,
    Caller,
    businesses_for,
    clear_cookie,
    guard,
    me_body,
    set_cookie,
)
from ..auth.passwords import MIN_LENGTH
from ..errors import SPECIFIC, ApiError
from ..forms import choice, email, problem, text
from ..shared import DATA

router = APIRouter()

CHALLENGE_GONE = "Your sign-in timed out. Enter your email and password again."
LINK_GONE = 'This link has expired or was already used. Ask for a new one: use "Forgot your password?" on the sign-in page.'
WRONG_PORTAL = {
    "owner": "This is a business account. Sign in on the Business tab.",
    "business_staff": "This is a business account. Sign in on the Business tab.",
    "lead_staff": "This is a lead staff account. Sign in on the Lead staff tab.",
    "admin": "This is an admin account. Sign in on the Admin tab.",
}
Visitor = Annotated[Caller, guard("visitor", rate="auth")]
SignedIn = Annotated[Caller, guard(*DATA["USER_ROLES"])]
Email = email("Enter your email address.")


def _typed(v):
    if not v:
        raise problem("Enter your password.")
    return v


class Login(BaseModel):
    email: Email
    password: Annotated[str, Field(max_length=1000), AfterValidator(_typed)]
    portal: choice(DATA["SIGN_IN_PORTALS"], "Choose a sign-in tab.") | None = None  # none given: any role


class Code(BaseModel):
    code: text(6, 6, "Enter the 6-digit code.", "Enter the 6-digit code.", pattern=r"[0-9]{6}")


class Reset(BaseModel):
    email: Email


class NewPassword(BaseModel):
    token: str = ""
    password: str = ""


def _suspended():
    return ApiError(403, code=SPECIFIC["accountSuspended"], message=SUSPENDED_MESSAGE)


def _invalid(field, message):
    return ApiError(422, fieldErrors={field: [message]})


def _at_this_computer(request):
    """The request was made to localhost, and no proxy or tunnel passed it on."""
    passed_on = ("x-forwarded-for", "x-forwarded-host", "forwarded", "cf-connecting-ip", "cf-ray")
    return bool(re.fullmatch(r"(localhost|127\.0\.0\.1|\[::1\])(:\d+)?", request.headers.get("host", ""))) and not any(
        request.headers.get(h) for h in passed_on)


async def _open_businesses(state, user):
    """The businesses of someone who may sign in; 403 when the person or their account is suspended."""
    businesses = await businesses_for(state.db, {"user_id": user["id"], **user})
    if user["status"] != "active" or not (user["role"] == "admin" or any(b["tenantStatus"] in SIGN_IN_STATUSES for b in businesses)):
        raise _suspended()
    return businesses


async def _start_session(request, response, user, businesses):
    state = request.app.state
    await state.sessions.remove(request.cookies.get(SESSION_COOKIE))  # a new token on every sign-in
    token, _ = await state.sessions.create(user["id"], "session")
    await state.db.query("update users set last_sign_in_at = now() where id = $1", [user["id"]])
    set_cookie(response, SESSION_COOKIE, token, state.settings.secure_cookies)
    return me_body(user, businesses)


async def _start_challenge(request, response, user_id, kind, about):
    state = request.app.state
    await state.sessions.remove(request.cookies.get(CHALLENGE_COOKIE))
    token, _ = await state.sessions.create(user_id, kind, about)
    set_cookie(response, CHALLENGE_COOKIE, token, state.settings.secure_cookies)


async def _start_setup(request, response, user):
    """The new secret goes to the person once, never into a log."""
    setup = request.app.state.sign_in.new_secret(user["email"])
    await _start_challenge(request, response, user["id"], "mfa_setup", {"email": user["email"], "secret": setup["secret"]})
    response.headers["Cache-Control"] = "no-store"
    return setup


async def _finish_challenge(request, response, kind, check, wrong, user_id=None):
    """The person of the challenge in the cookie, once check(provider_state) accepts their code. wrong: the error to retry after."""
    state = request.app.state
    challenge = await state.sessions.find(request.cookies.get(CHALLENGE_COOKIE), kind)
    if not challenge or (user_id and challenge["user_id"] != user_id):
        raise ApiError(401, clear_cookie=CHALLENGE_COOKIE, message=CHALLENGE_GONE)
    if not await check(challenge["provider_state"]):
        if await state.sessions.fail_attempt(challenge):
            raise wrong
        raise ApiError(401, clear_cookie=CHALLENGE_COOKIE, message=CHALLENGE_GONE)
    await state.sessions.remove_by_hash(challenge["token_hash"])
    clear_cookie(response, CHALLENGE_COOKIE, state.settings.secure_cookies)
    return {"id": challenge["user_id"], **{k: challenge[k] for k in ("email", "name", "role", "status", "tenant_id")}}


async def _finish_setup(request, response, code, user_id=None):
    state = request.app.state
    user = await _finish_challenge(
        request, response, "mfa_setup", lambda s: state.sign_in.confirm_secret(s["email"], s["secret"], code),
        _invalid("code", "That code did not work. Check the time on your phone and enter the latest code."), user_id)
    await state.db.query("update users set mfa_enabled = true where id = $1", [user["id"]])
    await log_activity(state.db, "user.mfa_enabled", tenant_id=user["tenant_id"], actor_id=user["id"], entity_type="user",
                       entity_id=user["id"])
    return user


@router.post("/api/auth/login")
async def login(request: Request, response: Response, body: Login, _: Visitor):
    state = request.app.state
    ok = await state.sign_in.password_ok(body.email, body.password)
    rows = await state.db.query("select id, email, name, role, status, tenant_id, mfa_enabled from users where email = $1",
                                [body.email]) if ok else []
    if not rows:
        raise ApiError(401, message="That email and password do not match. Check them and try again.")
    [user] = rows
    if body.portal and user["role"] not in DATA["SIGN_IN_PORTALS"][body.portal]:
        raise ApiError(403, message=WRONG_PORTAL.get(user["role"], "This account cannot sign in here."))
    businesses = await _open_businesses(state, user)
    if state.sign_in.skip_codes and _at_this_computer(request):
        return await _start_session(request, response, user, businesses)
    if user["mfa_enabled"]:
        await _start_challenge(request, response, user["id"], "mfa_challenge", {"email": user["email"]})
        return {"mfaRequired": True}
    if user["role"] in DATA["MFA_REQUIRED_ROLES"]:
        return {"mfaSetup": await _start_setup(request, response, user)}
    return await _start_session(request, response, user, businesses)


@router.post("/api/auth/mfa")
async def code(request: Request, response: Response, body: Code, _: Visitor):
    state = request.app.state
    user = await _finish_challenge(
        request, response, "mfa_challenge", lambda s: state.sign_in.code_ok(s["email"], body.code),
        ApiError(401, message="That code did not work. Enter the latest code from your authenticator app."))
    return await _start_session(request, response, user, await _open_businesses(state, user))


@router.post("/api/auth/mfa/setup")
async def first_code(request: Request, response: Response, body: Code, _: Visitor):
    """During sign-in, for someone who must use a code and had none."""
    user = await _finish_setup(request, response, body.code)
    return await _start_session(request, response, user, await _open_businesses(request.app.state, user))


Enroll = Annotated[Caller, guard(*DATA["USER_ROLES"], rate="auth")]


@router.post("/api/auth/mfa/enroll")
async def enroll(request: Request, response: Response, caller: Enroll):
    """Settings: a signed-in person turns codes on."""
    [user] = await request.app.state.db.query("select mfa_enabled from users where id = $1", [caller.user["id"]])
    if user["mfa_enabled"]:
        raise ApiError(409, message="Two-step sign-in is already on for this account.")
    return await _start_setup(request, response, caller.user)


@router.post("/api/auth/mfa/enroll/confirm")
async def confirm_enroll(request: Request, response: Response, body: Code, caller: Enroll):
    await _finish_setup(request, response, body.code, caller.user["id"])
    return {"mfaEnabled": True}


@router.get("/api/auth/password")
async def password_link(request: Request, response: Response, _: Visitor, token: str = ""):
    """The page an invitation or reset email links to: is the link still good, and whose is it."""
    link = await request.app.state.password_links.find(token)
    if not link:
        raise ApiError(404, message=LINK_GONE)
    response.headers["Cache-Control"] = "no-store"
    return link


@router.post("/api/auth/password", status_code=204)
async def set_password(request: Request, body: NewPassword, _: Visitor):
    """Sets the password from that link, once. The person then signs in as usual."""
    links, password = request.app.state.password_links, body.password
    if not MIN_LENGTH <= len(password) <= 200:
        raise _invalid("password", f"Use at least {MIN_LENGTH} characters.")
    link = await links.find(body.token)
    if link:
        name = link["email"].split("@")[0].lower()
        if len(name) >= 4 and name in password.lower():
            raise _invalid("password", "Choose a password that does not contain your email name.")
    if not link or not await links.use(body.token, password):
        raise ApiError(404, message=LINK_GONE)


@router.post("/api/auth/reset", status_code=202, response_class=Response)
async def reset(request: Request, body: Reset, _: Visitor):
    background.start(request.app.state.account_mailer.reset(body.email), "reset link")  # the answer takes the same time for everyone


@router.post("/api/auth/logout", status_code=204)
async def logout(request: Request, response: Response, caller: SignedIn):
    await request.app.state.sessions.remove_by_hash(caller.token_hash)
    clear_cookie(response, SESSION_COOKIE, request.app.state.settings.secure_cookies)


@router.get("/api/auth/csrf")
async def csrf(caller: SignedIn):
    return {"token": caller.csrf_token}


@router.get("/api/me")
async def me(caller: SignedIn):
    return me_body(caller.user, caller.businesses)
