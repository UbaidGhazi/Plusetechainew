"""The business dashboard, /api/app/* (docs/dashboards-plan.md, step 3): owners and business staff. Each route names its
screen, so the caller only reaches businesses whose plan opens it for them. Changes to the plan, routing, FAQs or new
businesses are requests to Deskavo, never direct edits."""

from typing import Annotated, Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from ..accounts import LIVE_CODES, LIVE_PLANS, NOT_LIVE, Faq, Hours, NewBusiness, PlanCode, add_user, check_email_free, faq_limit, invalid
from ..activity import log_activity
from ..auth.guard import Caller, guard
from ..errors import ApiError
from ..faq_chat import chat_greeting
from ..forms import Id, TimeZone, email, text
from ..leads import OVERDUE
from ..shared import DATA, PLANS, plan_by_code
from ..usage import usage_rows

router = APIRouter()
PAGE = 25
OUTCOME = {
    "callback": "Callback requested",
    "unclear": "Caller could not choose a business",
    "voicemail": "Sent to voicemail",
    "no_fallback": "No fallback set",
    "hung_up": "Caller hung up",
    "unavailable": "Receptionist unavailable",
    "no_number": "No callback number given",
}


def _screen(name):
    return Annotated[Caller, guard(*DATA["SUBSCRIBER_ROLES"], screen=name)]


def _first(rows, business_id):
    return next((r for r in rows if r["businessId"] == business_id), {})


def _own(rows, business_id):
    return [r for r in rows if r["businessId"] == business_id]


SUBSCRIPTIONS = """select s.business_id as "businessId", b.name as "businessName", s.plan_code as "planCode", s.plan_version as "planVersion",
       s.activation_date::text as "activationDate", p.name as "planName", p.monthly_cents as "monthlyCents",
       p.setup_cents as "setupCents", p.allowances
  from subscriptions s join plans p on p.code = s.plan_code and p.version = s.plan_version join businesses b on b.id = s.business_id
 where s.business_id = any($1::uuid[]) order by lower(b.name)"""
CHANNELS = """select business_id as "businessId", kind, state from channels where business_id = any($1::uuid[]) order by kind"""


def _agents(plan_code, channels):
    """Each agent the plan switches on, with its state: channel agents follow their channel."""
    states = {c["kind"]: c["state"] for c in channels}
    plan = plan_by_code(plan_code) or {"agents": []}
    return [{"key": k, "label": DATA["AGENT_LABELS"][k], "state": "manual" if k == "saved_replies" else states.get(k, "off")}
            for k in plan["agents"]]


async def _requests(db, tenant_id, kinds=None, business_id=None):
    return await db.query(
        """select r.id, r.business_id as "businessId", r.kind, r.status, r.details, r.created_at as "createdAt", u.name as "requestedBy"
             from (select * from change_requests where tenant_id = $1 and ($3::uuid is null or business_id = $3)
                    order by created_at desc limit 50) r left join users u on u.id = r.requested_by
            where $2::text[] is null or r.kind = any($2) order by r.created_at desc""", [tenant_id, kinds, business_id])


@router.get("/api/app/overview")
async def overview(request: Request, caller: _screen("overview")):
    """Lead counts and one card per business: its details, usage, agents, next lead due, people and latest lead events."""
    db, ids = request.app.state.db, caller.business_ids
    count = f"""count(*) filter (where l.status = 'new')::int as new,
                count(*) filter (where l.status = 'follow_up_due')::int as "followUpDue",
                count(*) filter (where {OVERDUE})::int as overdue,
                count(*) filter (where l.status = 'booked')::int as booked"""
    leads = "from leads l join businesses b on b.id = l.business_id where l.business_id = any($1::uuid[])"
    usage = await usage_rows(db, request.app.state.settings.now(), ids)
    [counts], subscriptions, info, lead_counts, upcoming, staff, events = await db.together([(sql, [ids]) for sql in (
        f"select {count} {leads}",
        SUBSCRIPTIONS,
        """select id as "businessId", time_zone as "timeZone", hours, callback_inbox as "callbackInbox"
             from businesses where id = any($1::uuid[])""",
        f"""select l.business_id as "businessId", {count}, count(*) filter (where l.status not in ('booked', 'closed'))::int as open
              {leads} group by l.business_id""",
        f"""select distinct on (l.business_id) l.business_id as "businessId", l.id as "leadId", l.contact_name as "contactName",
                   coalesce(l.next_action, l.request) as title, l.due_date::text as "dueDate", l.status
              {leads} and l.status <> 'closed' and l.due_date >= (now() at time zone b.time_zone)::date
             order by l.business_id, l.due_date, l.created_at""",
        """select m.business_id as "businessId", u.name from memberships m join users u on u.id = m.user_id
            where m.business_id = any($1::uuid[]) and u.status = 'active' order by u.name""",
        """select * from (
             select a.business_id as "businessId", a.action, a.details, a.created_at as at, u.name as "actorName",
                    l.contact_name as "contactName", l.id as "leadId",
                    row_number() over (partition by a.business_id order by a.created_at desc, a.id desc) as n
               from activity_log a left join users u on u.id = a.actor_id left join leads l on l.id = a.entity_id
              where a.business_id = any($1::uuid[]) and a.entity_type = 'lead'
                and a.action in ('lead.created', 'lead.assigned', 'lead.status_changed')
           ) x where n <= 5 order by at desc, n""",
    )])
    changed_to = {"lead.status_changed": "to", "lead.assigned": "ownerName"}
    cards = []
    for u in usage:
        b = u["businessId"]
        sub, own_events = _first(subscriptions, b), _own(events, b)
        cards.append({
            **u,
            "planName": sub.get("planName"),
            "agents": _agents(sub.get("planCode"), u["channels"]),
            **{k: v for k, v in _first(info, b).items() if k != "businessId"},
            "leadCounts": {k: _first(lead_counts, b).get(k, 0) for k in ("new", "followUpDue", "overdue", "booked", "open")},
            "upcoming": {k: v for k, v in _first(upcoming, b).items() if k != "businessId"} or None,
            "staff": [s["name"] for s in _own(staff, b)],
            "lastActivityAt": own_events[0]["at"] if own_events else None,
            # actorName None: a lead that came in by itself
            "activity": [{**{k: e[k] for k in ("action", "actorName", "contactName", "leadId", "at")},
                          "to": e["details"].get(changed_to.get(e["action"]))} for e in own_events],
        })
    return {"counts": counts, "businesses": cards}


@router.get("/api/app/calls")
async def calls(request: Request, caller: _screen("calls"), businessId: str = "", page: str = "1"):
    db = request.app.state.db
    if businessId and not caller.in_scope(businessId):
        raise ApiError(404)
    scope = [businessId] if businessId else caller.business_ids
    number = min(max(int(page), 1), 1_000_000) if page.isdecimal() else 1
    [total], rows = await db.together([
        ("select count(*)::int as n from voice_calls where business_id = any($1::uuid[]) and state = 'ended'", [scope]),
        (f"""select c.id, c.business_id as "businessId", b.name as "businessName", c.started_at as "startedAt", c.outcome,
                    c.ai_seconds as seconds, l.id as "leadId", l.ref as "leadRef", l.contact_name as caller, l.request as summary
               from voice_calls c join businesses b on b.id = c.business_id left join leads l on l.id = c.lead_id
              where c.business_id = any($1::uuid[]) and c.state = 'ended'
              order by c.started_at desc limit {PAGE} offset {(number - 1) * PAGE}""", [scope]),
    ])
    usage = await usage_rows(db, request.app.state.settings.now(), scope)
    return {
        "items": [{
            "id": r["id"], "businessId": r["businessId"], "businessName": r["businessName"], "startedAt": r["startedAt"],
            "caller": r["caller"] or "Caller left no details",
            "summary": r["summary"] or OUTCOME.get(r["outcome"], "No summary"),
            "outcome": OUTCOME.get(r["outcome"]),
            "minutes": round((r["seconds"] or 0) / 60 + 1e-9, 1),
            "leadId": r["leadId"], "leadRef": r["leadRef"],
        } for r in rows],
        "total": total["n"], "page": number, "pageSize": PAGE,
        "usage": [{"businessId": u["businessId"], "businessName": u["businessName"], "used": u["voiceMinutesUsed"],
                   "limit": u["voiceMinutesLimit"], "cycleStart": u["cycleStart"], "cycleEnd": u["cycleEnd"]} for u in usage],
    }


@router.get("/api/app/chat-widget")
async def chat_widget(request: Request, caller: _screen("chat_widget")):
    db = request.app.state.db
    scope = [s["businessId"] for s in await db.query(SUBSCRIPTIONS, [caller.business_ids]) if "web_chat" in plan_by_code(s["planCode"])["agents"]]
    rows, faqs = await db.together([
        ("""select b.id as "businessId", b.name as "businessName", b.fallback_destination as destination, w.state, w.site_key as "siteKey",
                   w.allowed_domains as "allowedDomains", f.state as form
              from businesses b left join channels w on w.business_id = b.id and w.kind = 'web_chat'
              left join channels f on f.business_id = b.id and f.kind = 'form' where b.id = any($1::uuid[]) order by b.name""", [scope]),
        ("""select s.business_id as "businessId", f.question, f.answer from faq_sets s join faqs f on f.faq_set_id = s.id
             where s.business_id = any($1::uuid[]) and s.version = (select max(version) from faq_sets x where x.business_id = s.business_id)
             order by f.position""", [scope]),
    ])
    usage = await usage_rows(db, request.app.state.settings.now(), scope)
    items = []
    for r in rows:
        used = _first(usage, r["businessId"])
        items.append({
            "businessId": r["businessId"], "businessName": r["businessName"], "state": r["state"] or "off",
            "greeting": chat_greeting(r["businessName"]),
            "faqs": [{"question": f["question"], "answer": f["answer"]} for f in _own(faqs, r["businessId"])],
            "fallback": {"formState": r["form"] or "off", "destination": r["destination"]},
            "siteKey": r["siteKey"], "allowedDomains": r["allowedDomains"] or [],
            "sessionsUsed": used["chatSessionsUsed"], "sessionsLimit": used["chatSessionsLimit"], "cycleEnd": used["cycleEnd"],
        })
    return {"items": items}


# ---------- businesses (owners) ----------

@router.get("/api/app/businesses")
async def businesses(request: Request, caller: _screen("businesses")):
    db, ids = request.app.state.db, caller.business_ids
    rows, subscriptions, channels = await db.together([
        ("""select b.id, b.name, b.time_zone as "timeZone", t.status from businesses b join tenants t on t.id = b.tenant_id
             where b.id = any($1::uuid[]) order by b.name""", [ids]),
        (SUBSCRIPTIONS, [ids]), (CHANNELS, [ids])])
    items = []
    for b in rows:
        sub = _first(subscriptions, b["id"])
        items.append({**b, "planCode": sub.get("planCode"), "planName": sub.get("planName"),
                      "agents": _agents(sub.get("planCode"), _own(channels, b["id"]))})
    return {"items": items, "plans": [{"code": p["code"], "name": p["name"]} for p in LIVE_PLANS],
            "requests": await _requests(db, caller.user["tenantId"], ["new_business"])}


@router.get("/api/app/businesses/{business_id}")
async def business(request: Request, business_id: Id, caller: _screen("businesses")):
    db = request.app.state.db
    if not caller.in_scope(business_id):
        raise ApiError(404)
    [row], subscriptions, sets, items = await db.together([
        ("""select id, name, time_zone as "timeZone", hours, callback_inbox as "callbackInbox", fallback_destination as "fallbackDestination"
              from businesses where id = $1""", [business_id]),
        (SUBSCRIPTIONS, [[business_id]]),
        ("""select version, approver_name as "approverName", approved_at as "approvedAt" from faq_sets
             where business_id = $1 order by version desc limit 1""", [business_id]),
        ("""select question, answer from faqs where faq_set_id = (
              select id from faq_sets where business_id = $1 order by version desc limit 1) order by position""", [business_id]),
    ])
    sub = _first(subscriptions, business_id)
    return {**row, "planCode": sub.get("planCode"), "planName": sub.get("planName"), "faqLimit": faq_limit(sub.get("allowances")),
            "faqs": {**sets[0], "items": items} if sets else None,
            "requests": await _requests(db, caller.user["tenantId"], business_id=business_id)}


class HoursChange(BaseModel):
    timeZone: TimeZone | None = None
    hours: Hours | None = None


@router.patch("/api/app/businesses/{business_id}", status_code=204)
async def change_hours(request: Request, business_id: Id, body: HoursChange, caller: _screen("businesses")):
    """Hours and time zone are the owner's to change. Routing and FAQs go to Deskavo for approval."""
    if not caller.in_scope(business_id):
        raise ApiError(404)
    changes = body.model_dump(exclude_none=True, exclude={"hours"})
    if body.hours:
        changes["hours"] = body.hours.model_dump()
    if not changes:
        raise invalid("hours", "Change the hours or the time zone.")
    async with request.app.state.db.transaction() as tx:
        await tx.query("""update businesses set time_zone = coalesce($2, time_zone), hours = coalesce($3::jsonb, hours), updated_at = now()
                           where id = $1""", [business_id, body.timeZone, changes.get("hours")])
        await log_activity(tx, "business.updated", business_id, actor_id=caller.user["id"], entity_type="business", entity_id=business_id,
                           fields=list(changes))


# ---------- requests to Deskavo (owners) ----------

Note = text(0, 500, long="Keep the note under 500 characters.")


class Noted(BaseModel):
    note: Note | None = None


class NewBusinessDetails(NewBusiness, Noted):
    planCode: PlanCode


class Routing(BaseModel):
    callbackInbox: email("Enter the inbox email address.")
    fallbackDestination: text(1, 200, "Enter where calls and chats go when AI is off.")


class RoutingDetails(Routing, Noted):
    pass


class FaqDetails(BaseModel):
    items: Annotated[list[Faq], Field(min_length=1, max_length=DATA["MAX_FAQS"])]


class PlanDetails(Noted):
    planCode: PlanCode


class ForBusiness(BaseModel):
    businessId: Id


class AddBusiness(BaseModel):
    kind: Literal["new_business"]
    businessId: None = None
    details: NewBusinessDetails


class ChangeRouting(ForBusiness):
    kind: Literal["routing"]
    details: RoutingDetails


class ChangeFaqs(ForBusiness):
    kind: Literal["faqs"]
    details: FaqDetails


class ChangePlan(ForBusiness):
    kind: Literal["plan_change"]
    details: PlanDetails


class Cancel(ForBusiness):
    kind: Literal["cancellation"]
    details: Noted


ChangeRequest = Annotated[AddBusiness | ChangeRouting | ChangeFaqs | ChangePlan | Cancel, Field(discriminator="kind")]


@router.post("/api/app/change-requests", status_code=201)
async def ask_for_change(request: Request, body: ChangeRequest, caller: Annotated[Caller, guard("owner")]):
    db, tenant = request.app.state.db, caller.user["tenantId"]
    needs = "billing" if body.kind in ("plan_change", "cancellation") else "businesses"
    reachable = [b["id"] for b in caller.businesses if needs in b["screens"]]
    if not reachable or (body.businessId and body.businessId not in reachable):
        raise ApiError(404)
    if body.kind in ("new_business", "plan_change") and body.details.planCode not in LIVE_CODES:
        raise invalid("planCode", NOT_LIVE)
    sub = _first(await db.query(SUBSCRIPTIONS, [[body.businessId]]), body.businessId) if body.businessId else {}
    if body.kind == "plan_change" and sub.get("planCode") == body.details.planCode:
        raise invalid("planCode", "This business is already on that plan.")
    if body.kind == "faqs" and len(body.details.items) > (limit := faq_limit(sub.get("allowances"))):
        raise invalid("items", f"Your plan includes up to {limit} FAQs.")
    details = body.details.model_dump(exclude_none=True)
    async with db.transaction() as tx:
        # One at a time per account, so two clicks cannot both pass the check below.
        await tx.query("select 1 from tenants where id = $1 for update", [tenant])
        if body.kind != "new_business" and await tx.query(
                "select 1 from change_requests where tenant_id = $1 and kind = $2 and status = 'pending' and business_id = $3",
                [tenant, body.kind, body.businessId]):
            raise ApiError(409, message="A request like this is already waiting for Deskavo. You will hear back soon.")
        [new] = await tx.query(
            """insert into change_requests (tenant_id, business_id, kind, details, requested_by) values ($1, $2, $3, $4, $5)
               returning id, created_at""", [tenant, body.businessId, body.kind, details, caller.user["id"]])
        await log_activity(tx, "change_request.created", body.businessId, tenant_id=tenant, actor_id=caller.user["id"],
                           entity_type="change_request", entity_id=new["id"], kind=body.kind)  # no FAQ text or contact details
    return {"id": new["id"], "kind": body.kind, "businessId": body.businessId, "status": "pending", "details": details,
            "createdAt": new["created_at"]}


# ---------- agents, billing, team, settings ----------

@router.get("/api/app/agents")
async def agents(request: Request, caller: _screen("agents")):
    ids = caller.business_ids
    rows, subscriptions, channels = await request.app.state.db.together([
        ("select id, name from businesses where id = any($1::uuid[]) order by name", [ids]), (SUBSCRIPTIONS, [ids]), (CHANNELS, [ids])])
    items = []
    for b in rows:
        sub = _first(subscriptions, b["id"])
        items.append({
            "businessId": b["id"], "businessName": b["name"], "planName": sub.get("planName"),
            "agents": [{**a, "guide": DATA["AGENT_GUIDES"][a["key"]]} for a in _agents(sub.get("planCode"), _own(channels, b["id"]))]})
    return {"items": items, "comingSoon": [{"code": p["code"], "name": p["name"]} for p in PLANS if p.get("comingSoon")]}


@router.get("/api/app/billing")
async def billing(request: Request, caller: _screen("billing")):
    db, tenant = request.app.state.db, caller.user["tenantId"]
    [account], subscriptions = await db.together([
        ("""select name, setup_fee_received as "setupFeeReceived", invoice_status as "invoiceStatus", internal,
                   setup_fee_cents as "setupCents", monthly_rate_cents as "monthlyCents",
                   stripe_subscription_id is not null as "paysByCard" from tenants where id = $1""", [tenant]),
        (SUBSCRIPTIONS, [caller.business_ids])])
    usage = await usage_rows(db, request.app.state.settings.now(), caller.business_ids)
    items = []
    for s in subscriptions:
        used = _first(usage, s["businessId"])
        items.append({**{k: v for k, v in s.items() if k != "allowances"}, "cycleStart": used["cycleStart"], "cycleEnd": used["cycleEnd"]})
    internal, payments = account.pop("internal"), request.app.state.payments
    account["cardAvailable"] = bool(payments and account["monthlyCents"] and not internal)
    account["cardTest"] = bool(payments and not payments.live)
    return {"account": account, "items": items,
            "plans": [{k: p[k] for k in ("code", "name", "monthlyCents", "setupCents")} for p in LIVE_PLANS],
            "requests": await _requests(db, tenant, ["plan_change", "cancellation"])}


async def _team(q, tenant_id):
    return await q.query(
        """select u.id, u.name, u.email, u.role, u.status,
                  coalesce(array_agg(m.business_id) filter (where m.business_id is not null), '{}') as "businessIds"
             from users u left join memberships m on m.user_id = u.id
            where u.tenant_id = $1 and u.status <> 'removed' group by u.id order by u.role desc, u.name""", [tenant_id])


@router.get("/api/app/team")
async def team(request: Request, caller: _screen("team")):
    return {"members": await _team(request.app.state.db, caller.user["tenantId"])}


class Invite(BaseModel):
    name: text(1, 120, "Enter their name.")
    email: email("Enter their work email.")
    businessIds: Annotated[list[Id], Field(min_length=1, max_length=50)]


@router.post("/api/app/team", status_code=201)
async def invite(request: Request, body: Invite, caller: _screen("team")):
    state, tenant = request.app.state, caller.user["tenantId"]
    businesses = list(dict.fromkeys(body.businessIds))
    if not all(caller.in_scope(b) for b in businesses):
        raise ApiError(404)
    async with state.db.transaction() as tx:
        await check_email_free(tx, body.email)
        user = await add_user(tx, body.email, body.name, "business_staff", tenant)
        await tx.query("insert into memberships (user_id, business_id) select $1, unnest($2::uuid[])", [user, businesses])
        await log_activity(tx, "team.invited", tenant_id=tenant, actor_id=caller.user["id"], entity_type="user", entity_id=user,
                           businesses=len(businesses))
        [member] = [m for m in await _team(tx, tenant) if m["id"] == user]
    await state.account_mailer.invite(user)
    return member


@router.delete("/api/app/team/{user_id}", status_code=204)
async def remove_member(request: Request, user_id: Id, caller: _screen("team")):
    state = request.app.state
    async with state.db.transaction() as tx:
        if not await tx.query(
                """update users set status = 'removed' where id = $1 and tenant_id = $2 and role = 'business_staff' and status <> 'removed'
                   returning id""", [user_id, caller.user["tenantId"]]):
            raise ApiError(404)
        await tx.query("delete from memberships where user_id = $1", [user_id])
        await log_activity(tx, "team.removed", tenant_id=caller.user["tenantId"], actor_id=caller.user["id"], entity_type="user",
                           entity_id=user_id)
    await state.sessions.remove_for_user(user_id)  # signed out everywhere, at once


@router.get("/api/app/settings")
async def settings(request: Request, caller: _screen("settings")):
    [row] = await request.app.state.db.query(
        """select notify_email as "notifyEmail", mfa_enabled as "mfaEnabled", email from users where id = $1""", [caller.user["id"]])
    return row


class SettingsChange(BaseModel):
    notifyEmail: bool


@router.patch("/api/app/settings")
async def change_settings(request: Request, body: SettingsChange, caller: _screen("settings")):
    await request.app.state.db.query("update users set notify_email = $2 where id = $1", [caller.user["id"], body.notifyEmail])
    return {"notifyEmail": body.notifyEmail}
