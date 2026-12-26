"""From a visitor's plan request to a live account (docs/dashboards-plan.md, step 6):

1. A visitor sends a request from /signup, and may pay for it by card at once (payments.py). No account is made.
2. An admin approves it: the account ("onboarding"), its business on the newest version of the plan, its channels
   (off) and the owner are made, and the owner is invited.
3. The owner sets up each business and submits it for activation (a change request).
4. An admin approves the activation (admin_panel.py): everything goes live from that day.
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, Field

from .. import background
from ..accounts import (
    LIVE_CODES,
    NOT_LIVE,
    Faq,
    Hours,
    NewBusiness,
    add_business,
    add_channels,
    add_user,
    check_email_free,
    faq_limit,
    invalid,
    latest_plan,
    subscribe,
)
from ..activity import log_activity
from ..auth.guard import Caller, guard
from ..errors import ApiError
from ..forms import Consent, ContactName, Id, Phone, TimeZone, choice, email, optional, spam_trap_filled, text, validated
from ..payments import UNAVAILABLE, stop_card
from ..shared import DATA, plan_by_code
from ..when import today_in
from .business import Note, Routing

router = APIRouter()
Admin = Annotated[Caller, guard("admin")]
Owner = Annotated[Caller, guard("owner")]
SENT = "select id, ref, status, paid_at from plan_requests"
DECIDED = "Someone already decided this request. Refresh to see the latest."


class PlanRequest(BaseModel):
    planCode: choice(LIVE_CODES, NOT_LIVE)
    name: ContactName
    email: email("Enter your work email.")
    phone: Phone = None
    businessName: text(1, 120, "Enter your business name.")
    timeZone: TimeZone
    note: optional(text(1, 1000)) = None
    consent: Consent
    idempotencyKey: Id


@router.post("/api/plan-requests", status_code=201)
async def plan_request(request: Request, response: Response, _: Annotated[Caller, guard("visitor", rate="inquiry", max_bytes=16 * 1024)]):
    raw = await request.body()
    if spam_trap_filled(raw):
        return {"reference": "PR-000000"}
    body = validated(PlanRequest, raw)
    async with request.app.state.db.transaction() as tx:
        # The same key, or the same person asking for the same plan again within a day, gets the first request back.
        first = await tx.query(f"{SENT} where idempotency_key = $1", [body.idempotencyKey]) or await tx.query(
            f"""{SENT} where contact_email = $1 and plan_code = $2 and status = 'pending'
                  and created_at >= now() - interval '24 hours' order by created_at limit 1""", [body.email, body.planCode])
        made = first or await tx.query(
            """insert into plan_requests (plan_code, contact_name, contact_email, contact_phone, business_name, time_zone, note, idempotency_key)
               values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (idempotency_key) do nothing
               returning id, ref, status, paid_at""",
            [body.planCode, body.name, body.email, body.phone, body.businessName, body.timeZone, body.note, body.idempotencyKey])
        if not made:  # the same key arrived twice at the same moment
            first = made = await tx.query(f"{SENT} where idempotency_key = $1", [body.idempotencyKey])
        if not first:  # no contact details in the log
            await log_activity(tx, "plan_request.created", entity_type="plan_request", entity_id=made[0]["id"], planCode=body.planCode,
                               ref=made[0]["ref"])
    if first:
        response.status_code = 200
    [r] = made
    # pay: opens Stripe's page below. Only where card payments are on, and while there is something to pay.
    can_pay = request.app.state.payments and r["status"] == "pending" and not r["paid_at"]
    return {"reference": r["ref"], **({"pay": r["id"], "test": not request.app.state.payments.live} if can_pay else {})}


@router.post("/api/plan-requests/{request_id}/checkout")
async def pay(request: Request, request_id: Id, _: Annotated[Caller, guard("visitor", rate="inquiry")]):
    if not request.app.state.payments:
        raise ApiError(503, message=UNAVAILABLE)
    return await request.app.state.payments.checkout_request(request_id, request.app.state.settings.now())


SELECT = """select r.id, r.ref, r.plan_code as "planCode", r.contact_name as "name", r.contact_email as "email", r.contact_phone as "phone",
       r.business_name as "businessName", r.time_zone as "timeZone", r.note, r.status, r.created_at as "createdAt",
       r.tenant_id as "tenantId", d.name as "decidedBy", r.decided_at as "decidedAt", r.decision_note as "decisionNote",
       r.paid_at as "paidAt"
  from plan_requests r left join users d on d.id = r.decided_by"""
Show = Literal["pending", "decided", "all"]


def shown(status):
    """Pending first, oldest first: the longest wait on top."""
    where = {"pending": "where r.status = 'pending'", "decided": "where r.status <> 'pending'", "all": ""}[status]
    return f"{where} order by (r.status = 'pending') desc, r.created_at {'asc' if status == 'pending' else 'desc'} limit 200"


@router.get("/api/admin/plan-requests")
async def plan_requests(request: Request, _: Admin, status: Show = "pending"):
    return {"items": await request.app.state.db.query(f"{SELECT} {shown(status)}")}


class Approve(BaseModel):
    decision: Literal["approve"]
    planCode: choice(LIVE_CODES, NOT_LIVE)
    businessName: text(1, 120, "Enter the business name.")
    timeZone: TimeZone
    ownerName: text(1, 120, "Enter the owner’s name.")
    ownerEmail: email("Enter the owner’s email.")
    billingDay: Annotated[int, Field(ge=1, le=28)]
    note: Note | None = None


class Reject(BaseModel):
    decision: Literal["reject"]
    note: Note | None = None


@router.post("/api/admin/plan-requests/{request_id}/decision")
async def decide(request: Request, request_id: Id, body: Annotated[Approve | Reject, Field(discriminator="decision")], caller: Admin):
    state, actor = request.app.state, caller.user["id"]
    owner = invite = None
    async with state.db.transaction() as tx:
        rows = await tx.query("""select plan_code, ref, status, paid_at, stripe_customer_id, stripe_subscription_id
                                   from plan_requests where id = $1 for update""", [request_id])
        if not rows:
            raise ApiError(404)
        [r] = rows
        if r["status"] != "pending":
            raise ApiError(409, message=DECIDED)
        tenant = None
        if body.decision == "approve":
            await check_email_free(tx, body.ownerEmail, 422, "ownerEmail")
            if r["paid_at"] and body.planCode != r["plan_code"]:
                raise invalid("planCode", "They already paid for the plan they asked for. Approve that one; it can be changed later.")
            tenant, owner, plan = await _open_account(tx, body, state.settings.now())
            if r["paid_at"]:
                await tx.query(
                    """update tenants set stripe_customer_id = $2, stripe_subscription_id = $3, setup_fee_received = true, invoice_status = 'paid'
                        where id = $1""", [tenant, r["stripe_customer_id"], r["stripe_subscription_id"]])
        elif r["paid_at"]:
            await stop_card(request, r["stripe_subscription_id"])  # a refund is made in Stripe
        status = "approved" if tenant else "rejected"
        await tx.query(
            "update plan_requests set status = $2, decided_by = $3, decided_at = now(), decision_note = $4, tenant_id = $5 where id = $1",
            [request_id, status, actor, body.note or None, tenant])
        about = {"tenant_id": tenant, "actor_id": actor}
        await log_activity(tx, f"plan_request.{status}", entity_type="plan_request", entity_id=request_id, ref=r["ref"],
                           planCode=plan["code"] if tenant else r["plan_code"], **about)
        if tenant:
            await log_activity(tx, "tenant.created", entity_type="tenant", entity_id=tenant, planCode=plan["code"],
                               planVersion=plan["version"], **about)
            await log_activity(tx, "user.created", entity_type="user", entity_id=owner, role="owner", **about)
    if owner:
        invite = await state.account_mailer.invite(owner)
        if r["paid_at"]:  # the card may have failed or been stopped while the request waited
            background.start(state.payments.refresh(tenant), "card payment status")
    [view] = await state.db.query(f"{SELECT} where r.id = $1", [request_id])
    return {**view, "invite": invite}  # "sent", "preview", "not_sent"; None when rejected


async def _open_account(tx, body: Approve, now):
    """The account starts "onboarding": its owner can sign in and set up, nothing is live yet. Rate and setup fee come
    from the plan's newest version."""
    plan, today = await latest_plan(tx, body.planCode), today_in(body.timeZone, now)
    [tenant] = await tx.query(
        """insert into tenants (name, status, plan_code, plan_version, setup_fee_cents, monthly_rate_cents, allowances, activation_date, billing_day)
           values ($1, 'onboarding', $2, $3, $4, $5, '{}', $6, $7) returning id""",
        [body.businessName, plan["code"], plan["version"], plan["setup_cents"], plan["monthly_cents"], today, body.billingDay])
    tenant = tenant["id"]
    business = await add_business(tx, tenant, NewBusiness(name=body.businessName, timeZone=body.timeZone))
    await subscribe(tx, business, tenant, plan["code"], plan["version"], today, body.billingDay)
    await add_channels(tx, business, plan["code"], form="off")
    return tenant, await add_user(tx, body.ownerEmail, body.ownerName, "owner", tenant), plan


# ---------- the owner's setup ----------

async def _onboarding(q, caller):
    """The owner's account while it is setting up; the setup screens do not exist for any other."""
    rows = await q.query("select id, name from tenants where id = $1 and status = 'onboarding' for update", [caller.user["tenantId"]])
    if not rows:
        raise ApiError(404)
    return rows[0]


def _plan_faq_limit(plan_code):
    return faq_limit((plan_by_code(plan_code) or {}).get("allowances"))


@router.get("/api/app/setup")
async def setup(request: Request, caller: Owner):
    db = request.app.state.db
    tenant = await _onboarding(db, caller)
    businesses, pending = await db.together([
        ("""select b.id, b.name, b.time_zone as "timeZone", b.hours, b.callback_inbox as "callbackInbox",
                   b.fallback_destination as "fallbackDestination", s.plan_code as "planCode"
              from businesses b join subscriptions s on s.business_id = b.id where b.tenant_id = $1 order by b.name""", [tenant["id"]]),
        ("select created_at from change_requests where tenant_id = $1 and kind = 'activation' and status = 'pending'", [tenant["id"]]),
    ])
    return {"accountName": tenant["name"], "submittedAt": pending[0]["created_at"] if pending else None,
            "businesses": [{**b, "planName": (plan_by_code(b["planCode"]) or {"name": b["planCode"]})["name"],
                            "faqLimit": _plan_faq_limit(b["planCode"])} for b in businesses]}


class SetUpBusiness(Routing):
    businessId: Id
    timeZone: TimeZone
    hours: Hours
    faqs: Annotated[list[Faq], Field(min_length=1, max_length=DATA["MAX_FAQS"])]


class Activation(BaseModel):
    businesses: Annotated[list[SetUpBusiness], Field(min_length=1, max_length=10)]


@router.post("/api/app/activation", status_code=201)
async def submit_setup(request: Request, body: Activation, caller: Owner):
    async with request.app.state.db.transaction() as tx:
        tenant = (await _onboarding(tx, caller))["id"]
        plans = {b["id"]: b["plan_code"] for b in await tx.query(
            "select b.id, s.plan_code from businesses b join subscriptions s on s.business_id = b.id where b.tenant_id = $1", [tenant])}
        sent = {b.businessId for b in body.businesses}
        if not sent <= plans.keys():
            raise ApiError(404)
        if sent != plans.keys():
            raise invalid("businesses", "Set up every business before you submit.")
        for b in body.businesses:
            if len(b.faqs) > (limit := _plan_faq_limit(plans[b.businessId])):
                raise invalid("faqs", f"Your plan includes up to {limit} FAQs.")
        if await tx.query("select 1 from change_requests where tenant_id = $1 and kind = 'activation' and status = 'pending'", [tenant]):
            raise ApiError(409, message="Your setup is already with Deskavo. You will hear back soon.")
        # Hours, time zone and routing are saved now (nothing is live yet); the FAQs wait in the request for an admin.
        for b in body.businesses:
            await tx.query(
                """update businesses set time_zone = $2, hours = $3, callback_inbox = $4, fallback_destination = $5, updated_at = now()
                    where id = $1""", [b.businessId, b.timeZone, b.hours.model_dump(), b.callbackInbox, b.fallbackDestination])
        details = {"businesses": [{"businessId": b.businessId, "faqs": [f.model_dump() for f in b.faqs]} for b in body.businesses]}
        [new] = await tx.query(
            """insert into change_requests (tenant_id, kind, details, requested_by) values ($1, 'activation', $2, $3)
               returning id, created_at""", [tenant, details, caller.user["id"]])
        await log_activity(tx, "change_request.created", tenant_id=tenant, actor_id=caller.user["id"], entity_type="change_request",
                           entity_id=new["id"], kind="activation")
    return {"id": new["id"], "kind": "activation", "status": "pending", "createdAt": new["created_at"]}
