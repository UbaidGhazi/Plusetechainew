"""Admin: Overview, Dashboard access, billing status, Approvals, and Plans and pricing (docs/dashboards-plan.md, step 4).
Every change is written to the activity log."""

import asyncio
from typing import Annotated, Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field, StringConstraints

from ..accounts import (
    LIVE_CODES,
    NewBusiness,
    PlanCode,
    activate,
    add_business,
    add_channels,
    change_plan,
    invalid,
    latest_plan,
    publish_faqs,
    subscribe,
)
from ..activity import log_activity
from ..errors import ApiError
from ..forms import Id, choice, text
from ..leads import lead_stats
from ..revenue import card_revenue, revenue_summary
from ..shared import APP_SCREENS, DATA, PLANS, plan_by_code, plan_screens
from ..usage import near_limit, usage_rows
from ..when import today_in
from .admin_accounts import Admin, Cents, Count
from .business import Note
from .plan_requests import DECIDED, Show, shown

router = APIRouter()
OUR_ZONE = "America/Toronto"  # Deskavo's own day, for "this month" and the chart


@router.get("/api/admin/overview")
async def overview(request: Request, _: Admin):
    db, now, payments = request.app.state.db, request.app.state.settings.now(), request.app.state.payments
    today = today_in(OUR_ZONE, now)
    figures, usage, revenue, stats = await asyncio.gather(db.together([
        ("""select count(*) filter (where status = 'active') as active, count(*) filter (where status = 'suspended') as suspended,
                   count(*) filter (where status = 'cancelled') as cancelled, count(*) filter (where status = 'onboarding') as onboarding
              from tenants""", []),
        ("""select b.id, b.tenant_id as "tenantId", t.name as "tenantName", t.status from businesses b
              join tenants t on t.id = b.tenant_id""", []),
        ("select count(*) as n from notifications where status = 'failed'", []),
        ("""select id, action, level, tenant_id as "tenantId", business_id as "businessId", details, created_at as "createdAt"
              from activity_log where level <> 'info' order by created_at desc, id desc limit 5""", []),
        ("""select (select count(*) from change_requests where status = 'pending')
                 + (select count(*) from plan_requests where status = 'pending') as n""", []),
    ]), usage_rows(db, now), revenue_summary(db, today), lead_stats(db, today, OUR_ZONE))
    [accounts], businesses, [failed], warnings, [pending] = figures
    account = {b["id"]: {"tenantId": b["tenantId"], "tenantName": b["tenantName"]} for b in businesses}
    return {
        "accounts": accounts,
        "activeBusinesses": sum(b["status"] == "active" for b in businesses),
        "usageWarnings": [{**r, **account[r["businessId"]]} for r in usage if near_limit(r)],
        "revenue": {**revenue, "byCard": await card_revenue(db, today, OUR_ZONE, not payments.live) if payments else None},
        **stats,
        "failedDeliveries": failed["n"],
        "recentWarnings": warnings,
        "pendingApprovals": pending["n"],
    }


# ---------- dashboard access ----------

async def _access(q, tenant_id):
    if not await q.query("select 1 from tenants where id = $1 and not internal", [tenant_id]):
        raise ApiError(404)
    subscriptions = await q.query(
        """select b.id as "businessId", b.name, s.plan_code as "planCode", s.plan_version as "planVersion",
                  s.activation_date::text as "activationDate", s.closed_screens as "closedScreens", p.name as "planName"
             from businesses b join subscriptions s on s.business_id = b.id
             left join plans p on p.code = s.plan_code and p.version = s.plan_version where b.tenant_id = $1 order by b.name""", [tenant_id])
    states = {(c["business_id"], c["kind"]): c["state"] for c in await q.query(
        "select c.business_id, c.kind, c.state from channels c join businesses b on b.id = c.business_id where b.tenant_id = $1", [tenant_id])}
    owners = await q.query(
        """select id, name, email, status, mfa_enabled as "mfaEnabled" from users
            where tenant_id = $1 and role = 'owner' and status <> 'removed' order by name""", [tenant_id])
    newest = {p["code"]: p for p in await q.query(
        "select distinct on (code) code, version, name from plans order by code, created_at desc, version desc")}
    businesses = []
    for s in subscriptions:
        opens, agents = plan_screens(s["planCode"]), (plan_by_code(s["planCode"]) or {"agents": []})["agents"]
        businesses.append({
            **s,
            "screens": [{"key": k, "label": DATA["APP_SCREEN_LABELS"][k], "inPlan": k in opens,
                         "closable": k in opens and k in DATA["CLOSABLE_SCREENS"], "open": k in opens and k not in s["closedScreens"]}
                        for k in APP_SCREENS],
            "agents": [{"key": k, "label": DATA["AGENT_LABELS"][k],
                        "state": "manual" if k == "saved_replies" else states.get((s["businessId"], k), "off")} for k in agents],
        })
    return {"tenantId": tenant_id, "businesses": businesses, "owners": owners, "plans": [newest[c] for c in LIVE_CODES if c in newest]}


@router.get("/api/admin/tenants/{tenant_id}/access")
async def access(request: Request, tenant_id: Id, _: Admin):
    return await _access(request.app.state.db, tenant_id)


class SubscriptionChange(BaseModel):
    planCode: PlanCode | None = None
    closedScreens: Annotated[list[str], Field(max_length=len(APP_SCREENS))] | None = None


@router.patch("/api/admin/businesses/{business_id}/subscription")
async def change_subscription(request: Request, business_id: Id, body: SubscriptionChange, caller: Admin):
    """Moves a business to another live plan, or closes screens its plan opens."""
    if body.planCode is None and body.closedScreens is None:
        raise invalid("planCode", "Change the plan or the screens.")
    sub = "select tenant_id, plan_code, closed_screens from subscriptions where business_id = $1 for update"
    async with request.app.state.db.transaction() as tx:
        rows = await tx.query(sub, [business_id])
        if not rows:
            raise ApiError(404)
        if body.planCode and body.planCode != rows[0]["plan_code"]:
            await change_plan(tx, caller, business_id, body.planCode)
        if body.closedScreens is not None:
            [now] = await tx.query(sub, [business_id])
            closed, before = list(dict.fromkeys(body.closedScreens)), now["closed_screens"]
            if not set(closed) <= set(DATA["CLOSABLE_SCREENS"]) & set(plan_screens(now["plan_code"])):
                raise invalid("closedScreens",
                              "Only Calls, Chat widget, Agents and Usage can be closed, and only when the plan opens them.")
            if set(closed) != set(before):
                await tx.query("update subscriptions set closed_screens = $2, updated_at = now() where business_id = $1", [business_id, closed])
                await log_activity(tx, "subscription.screens_changed", business_id, actor_id=caller.user["id"], entity_type="business",
                                   entity_id=business_id, closed=[s for s in closed if s not in before],
                                   opened=[s for s in before if s not in closed])
        return await _access(tx, rows[0]["tenant_id"])


class Billing(BaseModel):
    setupFeeReceived: bool | None = None
    invoiceStatus: choice(DATA["INVOICE_STATUSES"], "Choose a status.") | None = None


@router.patch("/api/admin/tenants/{tenant_id}/billing")
async def change_billing(request: Request, tenant_id: Id, body: Billing, caller: Admin):
    changes = body.model_dump(exclude_none=True)
    if not changes:
        raise invalid("invoiceStatus", "Change the setup fee or the invoice status.")
    async with request.app.state.db.transaction() as tx:
        rows = await tx.query(
            """update tenants set setup_fee_received = coalesce($2, setup_fee_received), invoice_status = coalesce($3, invoice_status)
                where id = $1 and not internal
               returning setup_fee_received as "setupFeeReceived", invoice_status as "invoiceStatus" """,
            [tenant_id, body.setupFeeReceived, body.invoiceStatus])
        if not rows:
            raise ApiError(404)
        await log_activity(tx, "billing.updated", tenant_id=tenant_id, actor_id=caller.user["id"], entity_type="tenant", entity_id=tenant_id,
                           level="warning" if body.invoiceStatus == "overdue" else "info", **changes)
    return rows[0]


# ---------- approvals: what owners asked for ----------

CHANGE = """select r.id, r.kind, r.status, r.details, r.created_at as "createdAt", r.tenant_id as "tenantId", t.name as "tenantName",
       r.business_id as "businessId", b.name as "businessName", u.name as "requestedBy", d.name as "decidedBy",
       r.decided_at as "decidedAt", r.decision_note as "decisionNote"
  from change_requests r join tenants t on t.id = r.tenant_id left join businesses b on b.id = r.business_id
  left join users u on u.id = r.requested_by left join users d on d.id = r.decided_by"""


@router.get("/api/admin/change-requests")
async def change_requests(request: Request, _: Admin, status: Show = "pending"):
    return {"items": await request.app.state.db.query(f"{CHANGE} {shown(status)}")}


async def _apply(tx, caller, r, now):
    """Does what an approved request asks for."""
    actor, business, details = caller.user["id"], r["business_id"], r["details"]
    about = {"actor_id": actor, "entity_type": "business", "requestId": r["id"]}
    match r["kind"]:
        case "activation":
            await activate(tx, caller, r["tenant_id"], details["businesses"], r["id"], now)
        case "routing":
            await tx.query("update businesses set callback_inbox = $2, fallback_destination = $3, updated_at = now() where id = $1",
                           [business, details["callbackInbox"], details["fallbackDestination"]])
            await log_activity(tx, "routing.changed", business, entity_id=business, fields=["callbackInbox", "fallbackDestination"], **about)
        case "faqs":
            await publish_faqs(tx, caller, business, details["items"], caller.user["name"], requestId=r["id"])
        case "plan_change":
            await change_plan(tx, caller, business, details["planCode"])
        case "cancellation":  # every channel off; leads, notes and history are kept
            off = await tx.query("""update channels set state = 'off', updated_at = now() where business_id = $1 and state <> 'off'
                                    returning id""", [business])
            await log_activity(tx, "business.cancelled", business, entity_id=business, level="warning", channelsChanged=len(off), **about)
        case "new_business":  # on the chosen plan from today, on the account's billing day
            plan = await latest_plan(tx, details["planCode"])
            [tenant] = await tx.query("select billing_day from tenants where id = $1", [r["tenant_id"]])
            business = await add_business(tx, r["tenant_id"], NewBusiness(**details))
            await subscribe(tx, business, r["tenant_id"], plan["code"], plan["version"], today_in(details["timeZone"], now),
                            tenant["billing_day"])
            await add_channels(tx, business, plan["code"])
            await tx.query("update change_requests set business_id = $2 where id = $1", [r["id"], business])
            await log_activity(tx, "business.created", business, entity_id=business, planCode=plan["code"], planVersion=plan["version"], **about)


class Decision(BaseModel):
    decision: Literal["approve", "reject"]
    note: Note | None = None


@router.post("/api/admin/change-requests/{request_id}/decision")
async def decide(request: Request, request_id: Id, body: Decision, caller: Admin):
    async with request.app.state.db.transaction() as tx:
        rows = await tx.query("select * from change_requests where id = $1 for update", [request_id])
        if not rows:
            raise ApiError(404)
        [r] = rows
        if r["status"] != "pending":
            raise ApiError(409, message=DECIDED)
        if body.decision == "approve":
            try:
                await _apply(tx, caller, r, request.app.state.settings.now())
            except ApiError as err:  # the plan is gone, or already the one in use: say so on the decision
                [message] = next(iter(err.extra["fieldErrors"].values()))
                raise invalid("decision", message) from None
        status = "approved" if body.decision == "approve" else "rejected"
        await tx.query("update change_requests set status = $2, decided_by = $3, decided_at = now(), decision_note = $4 where id = $1",
                       [request_id, status, caller.user["id"], body.note or None])
        await log_activity(tx, f"change_request.{status}", r["business_id"], tenant_id=r["tenant_id"], actor_id=caller.user["id"],
                           entity_type="change_request", entity_id=request_id, kind=r["kind"])
        return (await tx.query(f"{CHANGE} where r.id = $1", [request_id]))[0]


# ---------- plans and pricing ----------

async def _plans(q):
    rows = await q.query(
        """select p.code, p.version, p.name, p.monthly_cents as "monthlyCents", p.setup_cents as "setupCents", p.limits_text as "limitsText",
                  p.allowances, p.created_at as "createdAt",
                  (select count(*) from subscriptions s where s.plan_code = p.code and s.plan_version = p.version) as businesses
             from plans p order by p.created_at desc, p.version desc""")
    return [{"code": p["code"], "name": p["name"], "comingSoon": bool(p.get("comingSoon")), "agents": p["agents"],
             "versions": [r for r in rows if r["code"] == p["code"]]} for p in PLANS]


@router.get("/api/admin/plans")
async def plans(request: Request, _: Admin):
    return {"items": await _plans(request.app.state.db)}


class NewVersion(BaseModel):
    monthlyCents: Cents
    setupCents: Cents
    limitsText: text(1, 200, "Describe the limits.")
    allowances: dict[Annotated[str, StringConstraints(pattern="^[a-zA-Z]{1,40}$")], Count]


@router.post("/api/admin/plans/{code}/versions", status_code=201)
async def new_version(request: Request, code: str, body: NewVersion, caller: Admin):
    """A new version of a plan; the old one stays for the businesses on it."""
    plan = plan_by_code(code)
    if not plan:
        raise ApiError(404)
    async with request.app.state.db.transaction() as tx:
        await tx.query("select pg_advisory_xact_lock(hashtext($1))", [f"plan:{code}"])
        taken = {r["version"] for r in await tx.query("select version from plans where code = $1", [code])}
        month, n = today_in(OUR_ZONE, request.app.state.settings.now())[:7], len(taken) + 1
        while (version := f"{month}-v{n}") in taken:
            n += 1
        await tx.query(
            "insert into plans (code, version, name, monthly_cents, setup_cents, limits_text, allowances) values ($1, $2, $3, $4, $5, $6, $7)",
            [code, version, plan["name"], body.monthlyCents, body.setupCents, body.limitsText, body.allowances])
        await log_activity(tx, "plan.version_created", actor_id=caller.user["id"], entity_type="plan", code=code, version=version,
                           monthlyCents=body.monthlyCents, setupCents=body.setupCents)
        return next(p for p in await _plans(tx) if p["code"] == code)
