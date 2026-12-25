"""Admin: people who can sign in. Admins add admins, lead staff and owners; business staff are invited by their owner."""

from typing import Annotated, Literal

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel

from ..accounts import add_user, check_email_free, invalid
from ..activity import log_activity
from ..errors import ApiError
from ..forms import Id, choice, email, optional, text
from ..shared import DATA
from .admin_accounts import Admin, like

router = APIRouter()
Role = choice(DATA["USER_ROLES"], "Choose a role.")
USER = """select u.id, u.name, u.email, u.role, u.status, u.tenant_id as "tenantId", t.name as "tenantName",
       u.mfa_enabled as "mfaEnabled", u.last_sign_in_at as "lastSignInAt", u.password_hash is not null as "passwordSet"
  from users u left join tenants t on t.id = u.tenant_id"""


async def _user(q, user_id):
    rows = await q.query(f"{USER} where u.id = $1 and u.status <> 'removed'", [user_id])
    if not rows:
        raise ApiError(404)
    return rows[0]


async def _log(q, caller, user, action, level="info", **details):
    await log_activity(q, action, tenant_id=user["tenantId"], actor_id=caller.user["id"], entity_type="user", entity_id=user["id"], level=level,
                       **details)


async def _join_deskavo(q, user_id):
    """Lead staff work Deskavo's own leads."""
    await q.query("""insert into memberships (user_id, business_id) select $1, b.id from businesses b join tenants t on t.id = b.tenant_id
                      where t.internal on conflict do nothing""", [user_id])


class UserQuery(BaseModel):
    q: optional(text(0, 120)) = None
    role: optional(Role) = None


@router.get("/api/admin/users")
async def users(request: Request, _: Admin, query: Annotated[UserQuery, Query()]):
    return {"items": await request.app.state.db.query(
        f"""{USER} where u.status <> 'removed' and ($1::text is null or u.role = $1)
              and (u.name ilike $2 or u.email ilike $2 or t.name ilike $2)
             order by array_position(array['admin','lead_staff','owner','business_staff'], u.role), t.name nulls first, u.name""",
        [query.role, like(query.q or "")])}


class NewUser(BaseModel):
    name: text(1, 120, "Enter their name.")
    email: email("Enter their work email.")
    role: choice(DATA["ADMIN_CREATABLE_ROLES"], "Choose a role.")
    tenantId: optional(Id) = None  # the account an owner runs


@router.post("/api/admin/users", status_code=201)
async def add(request: Request, body: NewUser, caller: Admin):
    state = request.app.state
    tenant = body.tenantId if body.role == "owner" else None
    async with state.db.transaction() as tx:
        if body.role == "owner":
            if not tenant:
                raise invalid("tenantId", "Choose the account this owner runs.")
            rows = await tx.query("select status from tenants where id = $1 and not internal", [tenant])
            if not rows:
                raise invalid("tenantId", "Choose a subscriber account.")
            if rows[0]["status"] == "cancelled":
                raise invalid("tenantId", "This account is cancelled.")
        await check_email_free(tx, body.email)
        user_id = await add_user(tx, body.email, body.name, body.role, tenant)
        if body.role == "lead_staff":
            await _join_deskavo(tx, user_id)
        user = await _user(tx, user_id)
        await _log(tx, caller, user, "user.created", role=body.role)
    sent = await state.account_mailer.invite(user_id)
    return {**user, "inviteSent": sent == "sent", "invite": sent}


@router.post("/api/admin/users/{user_id}/invite")
async def invite_again(request: Request, user_id: Id, caller: Admin):
    """A lost email or an expired link: a new link, and the old one stops working."""
    state = request.app.state
    user = await _user(state.db, user_id)
    if user["status"] != "active":
        raise ApiError(404)
    sent = await state.account_mailer.invite(user_id)
    await _log(state.db, caller, user, "user.invite_sent", result=sent)
    if sent == "not_sent":
        raise ApiError(503, message="The invitation could not be sent. Check the email settings (SMTP_USER and SMTP_PASS), then try again.")
    return {"inviteSent": sent == "sent", "invite": sent}


class UserChange(BaseModel):
    role: Role | None = None
    status: Literal["active", "suspended"] | None = None


@router.patch("/api/admin/users/{user_id}")
async def change(request: Request, user_id: Id, body: UserChange, caller: Admin):
    if not body.role and not body.status:
        raise invalid("role", "Change the role or the status.")
    if user_id == caller.user["id"]:
        raise invalid("role" if body.role else "status", "Ask another admin to change your own account.")
    async with request.app.state.db.transaction() as tx:
        await tx.query("select 1 from users where id = $1 for update", [user_id])
        user = await _user(tx, user_id)
        if body.role and body.role != user["role"]:
            if {body.role, user["role"]} not in ({"admin", "lead_staff"}, {"owner", "business_staff"}):
                raise invalid("role", "Move people between admin and lead staff, or between owner and business staff.")
            await tx.query("update users set role = $2 where id = $1", [user_id, body.role])
            if body.role == "lead_staff":
                await _join_deskavo(tx, user_id)
            if body.role == "business_staff":  # a former owner keeps every business of the account
                await tx.query("""insert into memberships (user_id, business_id) select $1, id from businesses where tenant_id = $2
                                  on conflict do nothing""", [user_id, user["tenantId"]])
            await _log(tx, caller, user, "user.role_changed", **{"from": user["role"], "to": body.role})
        if body.status and body.status != user["status"]:
            await tx.query("update users set status = $2 where id = $1", [user_id, body.status])
            suspended = body.status == "suspended"
            await _log(tx, caller, user, "user.suspended" if suspended else "user.activated", "warning" if suspended else "info")
        user = await _user(tx, user_id)
    await request.app.state.sessions.remove_for_user(user_id)  # a new role or a suspension applies at once
    return user


@router.post("/api/admin/users/{user_id}/reset-mfa")
async def reset_codes(request: Request, user_id: Id, caller: Admin):
    """A lost phone: signed out, and they set up a new authenticator at the next sign-in."""
    if user_id == caller.user["id"]:
        raise invalid("mfa", "Ask another admin to reset your own two-step sign-in.")
    async with request.app.state.db.transaction() as tx:
        user = await _user(tx, user_id)
        await tx.query("update users set mfa_enabled = false, mfa_secret = null where id = $1", [user_id])
        await _log(tx, caller, user, "user.mfa_reset", "warning")
    await request.app.state.sessions.remove_for_user(user_id)
    return {**user, "mfaEnabled": False}
