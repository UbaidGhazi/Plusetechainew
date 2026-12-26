"""Admin: accounts, their businesses, FAQs and channels, the WhatsApp numbers and the activity log (spec 12). Every
change is written to the activity log."""

import re
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel, BeforeValidator, Field

from ..accounts import Faq, Hours, NewBusiness, PlanCode, add_business, invalid, publish_faqs, subscribe
from ..activity import activity_view, log_activity
from ..auth.guard import Caller, guard
from ..background import error_code, log
from ..errors import ApiError
from ..forms import Day, Id, TimeZone, choice, optional, text
from ..shared import DATA
from ..usage import near_limit, usage_rows
from .business import Routing

router = APIRouter()
Admin = Annotated[Caller, guard("admin")]
PAGE_SIZE = 50
TENANT = """select id, name, status, plan_code as "planCode", plan_version as "planVersion", setup_fee_cents as "setupFeeCents",
       monthly_rate_cents as "monthlyRateCents", allowances, private_exception as "privateException",
       activation_date::text as "activationDate", billing_day as "billingDay", setup_fee_received as "setupFeeReceived",
       invoice_status as "invoiceStatus", stripe_subscription_id is not null as "paysByCard", internal from tenants where id = $1"""
BUSINESS = """select id, tenant_id as "tenantId", name, time_zone as "timeZone", hours, callback_inbox as "callbackInbox",
       fallback_destination as "fallbackDestination" from businesses"""
CHANNEL = """select c.id, c.business_id as "businessId", c.kind, c.state, c.monthly_limit as "monthlyLimit",
       c.allowed_domains as "allowedDomains", c.phone_number as "phoneNumber", c.link_status as "linkStatus",
       c.link_seen_at as "linkSeenAt" from channels c"""


def like(words):
    """A text to look for anywhere, with its own % and _ taken literally."""
    return "%" + re.sub(r"([\\%_])", r"\\\1", words) + "%"


async def _tenant(q, tenant_id):
    rows = await q.query(TENANT, [tenant_id])
    if not rows:
        raise ApiError(404)
    businesses = await q.query(f"{BUSINESS} where tenant_id = $1 order by name", [tenant_id])
    channels = await q.query(f"{CHANNEL} join businesses b on b.id = c.business_id where b.tenant_id = $1 order by c.kind", [tenant_id])
    return {**rows[0], "businesses": [{**b, "channels": [c for c in channels if c["businessId"] == b["id"]]} for b in businesses]}


async def _business(q, business_id):
    [row] = await q.query(f"{BUSINESS} where id = $1", [business_id])
    return {**row, "channels": await q.query(f"{CHANNEL} where c.business_id = $1 order by c.kind", [business_id])}


async def _lock_business(q, business_id):
    if not await q.query("select 1 from businesses where id = $1 for update", [business_id]):
        raise ApiError(404)


@router.get("/api/admin/tenants")
async def tenants(request: Request, _: Admin, q: str = ""):
    db = request.app.state.db
    rows, businesses, channels = await db.together([
        ('select id, name, plan_code as "planCode", status from tenants where name ilike $1 order by name', [like(q.strip()[:120])]),
        ("select id, tenant_id from businesses", []),
        ("""select b.tenant_id, b.name as "businessName", c.kind, c.state from channels c join businesses b on b.id = c.business_id
             order by b.name, c.kind""", []),
    ])
    account = {b["id"]: b["tenant_id"] for b in businesses}
    warned = {account.get(r["businessId"]) for r in await usage_rows(db, request.app.state.settings.now()) if near_limit(r)}
    return [{**t, "channels": [{k: c[k] for k in ("businessName", "kind", "state")} for c in channels if c["tenant_id"] == t["id"]],
             "usageWarning": t["id"] in warned} for t in rows]


Cents = Annotated[int, Field(ge=0, le=100_000_000)]
Count = Annotated[int, Field(ge=0, le=10_000_000)]


class Allowances(BaseModel):
    voiceMinutes: Count | None = None
    chatSessions: Count | None = None


class NewTenant(BaseModel):
    name: text(1, 120, "Enter the account name.")
    planCode: choice(DATA["PLAN_CODES"], "Choose a listed package.")
    planVersion: PlanCode
    setupFeeCents: Cents
    monthlyRateCents: Cents
    allowances: Allowances
    privateException: bool = False
    activationDate: Day
    billingDay: Annotated[int, Field(ge=1, le=28)] = 1
    businesses: Annotated[list[NewBusiness], Field(min_length=1, max_length=10)]


@router.post("/api/admin/tenants", status_code=201)
async def add_tenant(request: Request, body: NewTenant, caller: Admin):
    async with request.app.state.db.transaction() as tx:
        if not await tx.query("select 1 from plans where code = $1 and version = $2", [body.planCode, body.planVersion]):
            raise invalid("planVersion", "That package version is not listed.")
        [new] = await tx.query(
            """insert into tenants (name, plan_code, plan_version, setup_fee_cents, monthly_rate_cents, allowances, private_exception,
                                    activation_date, billing_day) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id""",
            [body.name, body.planCode, body.planVersion, body.setupFeeCents, body.monthlyRateCents,
             body.allowances.model_dump(exclude_none=True), body.privateException, body.activationDate, body.billingDay])
        tenant = new["id"]
        for b in body.businesses:
            business = await add_business(tx, tenant, b)
            # Every business starts with the web form on; voice and chat are added when set up.
            await tx.query("insert into channels (business_id, kind, state) values ($1, 'form', 'on')", [business])
            await subscribe(tx, business, tenant, body.planCode, body.planVersion, body.activationDate, body.billingDay)
        await log_activity(tx, "tenant.created", tenant_id=tenant, actor_id=caller.user["id"], entity_type="tenant", entity_id=tenant,
                           planCode=body.planCode, planVersion=body.planVersion, businesses=len(body.businesses))
        return await _tenant(tx, tenant)


@router.get("/api/admin/tenants/{tenant_id}")
async def tenant(request: Request, tenant_id: Id, _: Admin):
    return await _tenant(request.app.state.db, tenant_id)


async def _stop_card(request, subscription):
    try:
        await request.app.state.payments.stop(subscription)
    except Exception as err:  # also when card payments are switched off here
        log.warning("payments: the card payments could not be stopped (%s)", error_code(err))
        raise ApiError(503, message="We could not stop this account's card payments in Stripe, so nothing changed. Try again.") from err


class StatusChange(BaseModel):
    action: Literal["activate", "suspend", "cancel"]
    reason: text(0, 500) | None = None


@router.post("/api/admin/tenants/{tenant_id}/status")
async def change_status(request: Request, tenant_id: Id, body: StatusChange, caller: Admin):
    """Suspending sends live channels to the fallback destination; cancelling turns them all off. Activating leaves them
    as they are, so an admin turns each back on on purpose."""
    to = {"activate": "active", "suspend": "suspended", "cancel": "cancelled"}[body.action]
    async with request.app.state.db.transaction() as tx:
        rows = await tx.query("select status, stripe_subscription_id from tenants where id = $1 for update", [tenant_id])
        if not rows:
            raise ApiError(404)
        before = rows[0]["status"]
        if before == to:
            raise ApiError(409, message="The account is already in that state.")
        if before == "onboarding" and to != "cancelled":
            raise ApiError(409, message="This account is still setting up. Approve its activation request in Approvals, or cancel it.")
        if to == "cancelled" and (subscription := rows[0]["stripe_subscription_id"]):
            await _stop_card(request, subscription)  # first: a cancelled account must never be charged again
            await tx.query("update tenants set stripe_subscription_id = null where id = $1", [tenant_id])
        # cancelled_at dates the end of the account's revenue; reactivating clears it.
        await tx.query(
            "update tenants set status = $2, cancelled_at = case when $2 = 'cancelled' then current_date end where id = $1", [tenant_id, to])
        changed = []
        if to != "active":
            changed = await tx.query(
                f"""update channels c set state = $2, updated_at = now() from businesses b
                     where b.id = c.business_id and b.tenant_id = $1 and {"c.state = 'on'" if to == 'suspended' else "c.state <> 'off'"}
                    returning c.id""", [tenant_id, "fallback" if to == "suspended" else "off"])
        await log_activity(tx, f"tenant.{'activated' if to == 'active' else to}", tenant_id=tenant_id, actor_id=caller.user["id"],
                           entity_type="tenant", entity_id=tenant_id, level="info" if to == "active" else "warning",
                           reason=body.reason or None, channelsChanged=len(changed), **{"from": before, "to": to})
        return await _tenant(tx, tenant_id)


# ---------- businesses ----------

class BusinessChange(BaseModel):
    name: text(1, 120, "Enter the business name.") | None = None
    timeZone: TimeZone | None = None
    hours: Hours | None = None


@router.patch("/api/admin/businesses/{business_id}")
async def change_business(request: Request, business_id: Id, body: BusinessChange, caller: Admin):
    async with request.app.state.db.transaction() as tx:
        await _lock_business(tx, business_id)
        await tx.query(
            """update businesses set name = coalesce($2, name), time_zone = coalesce($3, time_zone), hours = coalesce($4::jsonb, hours),
                      updated_at = now() where id = $1""",
            [business_id, body.name, body.timeZone, body.hours and body.hours.model_dump()])
        await log_activity(tx, "business.profile_changed", business_id, actor_id=caller.user["id"], entity_type="business",
                           entity_id=business_id, fields=[k for k in ("name", "timeZone", "hours") if getattr(body, k) is not None])
        return await _business(tx, business_id)


@router.patch("/api/admin/businesses/{business_id}/routing")
async def change_routing(request: Request, business_id: Id, body: Routing, caller: Admin):
    async with request.app.state.db.transaction() as tx:
        await _lock_business(tx, business_id)
        await tx.query("update businesses set callback_inbox = $2, fallback_destination = $3, updated_at = now() where id = $1",
                       [business_id, body.callbackInbox, body.fallbackDestination])
        await log_activity(tx, "routing.changed", business_id, actor_id=caller.user["id"], entity_type="business", entity_id=business_id,
                           fields=["callbackInbox", "fallbackDestination"])
        return await _business(tx, business_id)


async def _faqs(q, business_id):
    versions = await q.query("""select version, approver_name as "approverName", approved_at as "approvedAt" from faq_sets
                                 where business_id = $1 order by version desc""", [business_id])
    items = await q.query(
        """select question, answer from faqs where faq_set_id = (
             select id from faq_sets where business_id = $1 order by version desc limit 1) order by position""", [business_id])
    return {"live": {**versions[0], "items": items} if versions else None, "versions": versions}


@router.get("/api/admin/businesses/{business_id}/faqs")
async def faqs(request: Request, business_id: Id, _: Admin):
    db = request.app.state.db
    if not await db.query("select 1 from businesses where id = $1", [business_id]):
        raise ApiError(404)
    return await _faqs(db, business_id)


class FaqSet(BaseModel):
    approverName: text(1, 120, "Who approved these answers?")
    items: Annotated[list[Faq], Field(max_length=DATA["MAX_FAQS"])]


@router.put("/api/admin/businesses/{business_id}/faqs", status_code=201)
async def new_faqs(request: Request, business_id: Id, body: FaqSet, caller: Admin):
    async with request.app.state.db.transaction() as tx:
        await _lock_business(tx, business_id)
        await publish_faqs(tx, caller, business_id, [f.model_dump() for f in body.items], body.approverName)
        return (await _faqs(tx, business_id))["live"]


# ---------- channels ----------

class ChannelChange(BaseModel):
    state: choice(DATA["CHANNEL_STATES"], "Choose a state.") | None = None
    monthlyLimit: Count | None = None  # null: no cap of its own


@router.patch("/api/admin/channels/{channel_id}")
async def change_channel(request: Request, channel_id: Id, body: ChannelChange, caller: Admin):
    given = body.model_fields_set
    if not given:
        raise invalid("_form", "Change at least one field.")
    async with request.app.state.db.transaction() as tx:
        rows = await tx.query("select business_id, kind, state, monthly_limit from channels where id = $1 for update", [channel_id])
        if not rows:
            raise ApiError(404)
        [before] = rows
        state = body.state or before["state"]
        limit = body.monthlyLimit if "monthlyLimit" in given else before["monthly_limit"]
        await tx.query("update channels set state = $2, monthly_limit = $3, updated_at = now() where id = $1", [channel_id, state, limit])
        await log_activity(tx, "channel.state_changed", before["business_id"], actor_id=caller.user["id"], entity_type="channel",
                           entity_id=channel_id, level="warning" if state == "off" else "info", kind=before["kind"], monthlyLimit=limit,
                           **{"from": before["state"], "to": state})
        return (await tx.query(f"{CHANNEL} where c.id = $1", [channel_id]))[0]


def _digits(v):
    return re.sub(r"[\s().-]", "", v).removeprefix("+") if isinstance(v, str) else v


WHATSAPP_NUMBER = "Enter the WhatsApp number with its country code, like +1 902 555 0100."


class WhatsAppNumber(BaseModel):
    phoneNumber: Annotated[text(7, 15, WHATSAPP_NUMBER, WHATSAPP_NUMBER, pattern=r"[1-9][0-9]+"), BeforeValidator(_digits)]
    monthlyLimit: Annotated[int, Field(ge=0, le=100_000)] | None = 300  # conversations a month; null: no cap


@router.post("/api/admin/businesses/{business_id}/whatsapp", status_code=201)
async def add_whatsapp(request: Request, business_id: Id, body: WhatsAppNumber, caller: Admin):
    """A WhatsApp number for a business. It starts on, not linked yet: the owner links it with the QR code. One per
    business, a number belongs to one business, and a voice receptionist's number is refused."""
    async with request.app.state.db.transaction() as tx:
        await _lock_business(tx, business_id)
        problem = None
        taken = {re.sub(r"^00", "", re.sub(r"[^0-9]", "", c["phone_number"])): c["kind"]
                 for c in await tx.query("select kind, phone_number from channels where phone_number is not null")}
        if await tx.query("select 1 from channels where business_id = $1 and kind = 'whatsapp'", [business_id]):
            problem = "This business already has a WhatsApp number."
        elif taken.get(body.phoneNumber) == "voice":
            problem = "That is a voice receptionist number. Use the business’s own WhatsApp number."
        elif body.phoneNumber in taken:
            problem = "Another business already uses this WhatsApp number."
        if problem:
            raise ApiError(409, message=problem, fieldErrors={"phoneNumber": [problem]})
        [new] = await tx.query(
            "insert into channels (business_id, kind, state, phone_number, monthly_limit) values ($1, 'whatsapp', 'on', $2, $3) returning id",
            [business_id, body.phoneNumber, body.monthlyLimit])
        await log_activity(tx, "channel.whatsapp_added", business_id, actor_id=caller.user["id"], entity_type="channel", entity_id=new["id"],
                           numberEnding=body.phoneNumber[-4:], monthlyLimit=body.monthlyLimit)
        return (await tx.query(f"{CHANNEL} where c.id = $1", [new["id"]]))[0]


@router.get("/api/admin/whatsapp")
async def whatsapp_numbers(request: Request, _: Admin):
    """Every WhatsApp number: its link, this cycle's conversations, and customers waiting for the team."""
    db = request.app.state.db
    rows = await db.query(
        """select c.id, c.state, c.phone_number as "phoneNumber", c.link_status as "linkStatus", c.link_seen_at as "linkSeenAt",
                  b.id as "businessId", b.name as "businessName", t.id as "tenantId", t.name as "tenantName", t.status as "tenantStatus",
                  (select max(last_message_at) from wa_conversations w where w.channel_id = c.id) as "lastMessageAt",
                  (select count(*) from leads l where l.business_id = b.id and l.channel = 'whatsapp' and l.status = 'new') as "newLeads",
                  (select count(*) from leads l where l.business_id = b.id and l.channel = 'whatsapp'
                      and l.created_at > now() - interval '30 days') as "leads30Days"
             from channels c join businesses b on b.id = c.business_id join tenants t on t.id = b.tenant_id
            where c.kind = 'whatsapp' order by t.name, b.name""")
    usage = {u["businessId"]: u for u in await usage_rows(db, request.app.state.settings.now(), [r["businessId"] for r in rows])}
    return {"items": [{**r, "conversationsUsed": usage[r["businessId"]]["waConversationsUsed"],
                       "conversationsLimit": usage[r["businessId"]]["waConversationsLimit"],
                       "cycleEnd": usage[r["businessId"]]["cycleEnd"]} for r in rows]}


class ActivityQuery(BaseModel):
    level: optional(choice(DATA["ACTIVITY_LEVELS"], "Choose a level.")) = None
    tenantId: optional(Id) = None
    page: Annotated[int, Field(ge=1, le=1_000_000)] = 1


@router.get("/api/admin/activity")
async def activity(request: Request, _: Admin, query: Annotated[ActivityQuery, Query()]):
    where, params = "where ($1::text is null or a.level = $1) and ($2::uuid is null or a.tenant_id = $2)", [query.level, query.tenantId]
    [total], rows = await request.app.state.db.together([
        (f"select count(*) as n from activity_log a {where}", params),
        (f"""select a.*, u.name as actor_name from activity_log a left join users u on u.id = a.actor_id {where}
              order by a.created_at desc, a.id desc limit {PAGE_SIZE} offset {(query.page - 1) * PAGE_SIZE}""", params)])
    return {"items": [activity_view(r) for r in rows], "total": total["n"], "page": query.page, "pageSize": PAGE_SIZE}
