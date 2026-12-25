"""The signed-in person and their company: my profile, my businesses, usage."""

from typing import Annotated, Literal

from fastapi import APIRouter, Query, Request
from pydantic import AfterValidator, BaseModel

from ..auth.guard import Caller, guard
from ..errors import ApiError
from ..forms import Id, check_day, optional, text
from ..shared import DATA
from ..spreadsheet import csv_file
from ..usage import cycle_for, usage_rows
from ..when import today_in

router = APIRouter()
SignedIn = Annotated[Caller, guard(*DATA["USER_ROLES"])]


class Profile(BaseModel):
    """What people may change about themselves. Role and email are an admin's to change."""

    name: text(1, 120, "Enter your name.", "Keep your name under 120 characters.") | None = None
    notifyEmail: bool | None = None


@router.get("/api/profile")
async def profile(request: Request, caller: SignedIn):
    everyone, me = caller.business_ids is None, caller.user["id"]
    params = [me] if everyone else [me, caller.business_ids]
    [user], [leads], activity = await request.app.state.db.together([
        ("""select name, email, role, status, mfa_enabled as "mfaEnabled", notify_email as "notifyEmail", created_at as "createdAt",
                   last_sign_in_at as "lastSignInAt" from users where id = $1""", [me]),
        (f"""select count(*)::int as owned, count(*) filter (where status = 'booked')::int as booked from leads
              where owner_id = $1 {'' if everyone else 'and business_id = any($2::uuid[])'}""", params),
        (f"""select id, action, level, details, created_at as "createdAt" from activity_log
              where actor_id = $1 {'' if everyone else 'and (business_id is null or business_id = any($2::uuid[]))'}
              order by created_at desc, id desc limit 6""", params),
    ])
    return {**user, "leads": leads, "activity": activity}


@router.patch("/api/profile")
async def change_profile(request: Request, body: Profile, caller: SignedIn):
    if body.name is None and body.notifyEmail is None:
        raise ApiError(422, fieldErrors={"name": ["Change your name or your emails."]})
    await request.app.state.db.query(
        "update users set name = coalesce($2, name), notify_email = coalesce($3, notify_email) where id = $1",
        [caller.user["id"], body.name, body.notifyEmail])
    return await profile(request, caller)


@router.get("/api/tenant")
async def company(request: Request, caller: Annotated[Caller, guard(*DATA["SUBSCRIBER_ROLES"])]):
    """Their company, with only the businesses they belong to. No billing."""
    businesses, channels = await request.app.state.db.together([
        ("""select id, tenant_id as "tenantId", name, time_zone as "timeZone", hours, callback_inbox as "callbackInbox",
                   fallback_destination as "fallbackDestination" from businesses where id = any($1::uuid[]) order by name""",
         [caller.business_ids]),
        ("""select id, business_id as "businessId", kind, state, monthly_limit as "monthlyLimit", allowed_domains as "allowedDomains",
                   phone_number as "phoneNumber" from channels where business_id = any($1::uuid[]) order by kind""", [caller.business_ids]),
    ])
    first = caller.businesses[0]
    return {"id": first["tenantId"], "name": first["tenantName"], "status": first["tenantStatus"],
            "businesses": [{**b, "channels": [c for c in channels if c["businessId"] == b["id"]]} for b in businesses]}


def _cycle(v):
    """This one, the one before, or the one with a given day in it."""
    return v if v in ("current", "previous") else check_day(v)


class UsageQuery(BaseModel):
    cycle: Annotated[str, AfterValidator(_cycle)] = "current"
    businessId: optional(Id) = None
    tenantId: optional(Id) = None  # admins: one customer's businesses
    format: Literal["json", "csv"] = "json"


@router.get("/api/usage")
async def usage(request: Request, query: Annotated[UsageQuery, Query()],
                caller: Annotated[Caller, guard("admin", "owner", "business_staff", screen="usage")]):
    """What was used against the allowance, per business, for one billing cycle."""
    if (query.businessId and not caller.in_scope(query.businessId)) or (query.tenantId and caller.user["role"] != "admin"):
        raise ApiError(404)
    db, now = request.app.state.db, request.app.state.settings.now()
    ids = caller.business_ids
    if query.businessId:
        ids = [query.businessId]
    elif query.tenantId:
        ids = [b["id"] for b in await db.query("select id from businesses where tenant_id = $1", [query.tenantId])]
    rows = await usage_rows(db, now, ids, query.cycle)
    cycle = {"start": rows[0]["cycleStart"], "end": rows[0]["cycleEnd"]} if rows else cycle_for(today_in("America/Toronto", now), 1)
    if query.format == "csv":
        columns = {"Business": "businessName", "Cycle start": "cycleStart", "Cycle end": "cycleEnd",
                   "Voice minutes used": "voiceMinutesUsed", "Voice minutes limit": "voiceMinutesLimit",
                   "Chat sessions used": "chatSessionsUsed", "Chat sessions limit": "chatSessionsLimit",
                   "WhatsApp conversations used": "waConversationsUsed", "WhatsApp conversations limit": "waConversationsLimit"}
        return csv_file(f"usage-{cycle['start']}.csv", rows, [(h, lambda r, k=k: r.get(k)) for h, k in columns.items()])
    return {"cycle": cycle, "rows": rows}
