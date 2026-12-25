"""Accounts, their businesses and plans: what the admin screens, approvals and sign-up share. q is the database or a transaction."""

from pydantic import BaseModel

from .activity import log_activity
from .errors import ApiError
from .forms import TimeZone, text
from .shared import DATA, PLANS, plan_by_code, plan_screens
from .when import today_in

LIVE_PLANS = [p for p in PLANS if not p.get("comingSoon")]
LIVE_CODES = [p["code"] for p in LIVE_PLANS]
NOT_LIVE = "Choose one of the plans available now."
EMAIL_TAKEN = "Someone already uses this email. Use a different one."
MAX_FAQS = DATA["MAX_FAQS"]
PlanCode = text(1, 60, "Choose a plan.")
Clock = text(need="Use 24-hour time, e.g. 09:00.", pattern=r"([01][0-9]|2[0-3]):[0-5][0-9]")


class DayHours(BaseModel):
    open: Clock
    close: Clock


class Hours(BaseModel):
    """None: closed that day."""

    mon: DayHours | None
    tue: DayHours | None
    wed: DayHours | None
    thu: DayHours | None
    fri: DayHours | None
    sat: DayHours | None
    sun: DayHours | None


class Faq(BaseModel):
    question: text(1, 200, "Enter the question.", "Keep questions under 200 characters.")
    answer: text(1, 1000, "Enter the answer.", "Keep answers under 1,000 characters.")


class NewBusiness(BaseModel):
    name: text(1, 120, "Enter the business or location name.")
    timeZone: TimeZone


def invalid(field, message):
    return ApiError(422, fieldErrors={field: [message]})


def faq_limit(allowances):
    return (allowances or {}).get("faqs") or MAX_FAQS


async def check_email_free(q, email, status=409, field="email"):
    if await q.query("select 1 from users where email = $1", [email]):
        raise ApiError(status, fieldErrors={field: [EMAIL_TAKEN]})


async def latest_plan(q, code):
    """The newest version of a plan that can be bought now: the one new subscriptions use."""
    rows = await q.query("select * from plans where code = $1 order by created_at desc, version desc limit 1",
                         [code]) if code in LIVE_CODES else []
    if not rows:
        raise invalid("planCode", NOT_LIVE)
    return rows[0]


async def add_channels(q, business_id, plan_code, form="on"):
    """The channels the plan's agents need: switched off, so an admin turns each on on purpose."""
    for kind in plan_by_code(plan_code)["agents"]:
        if kind in DATA["CHANNEL_KINDS"]:
            await q.query("insert into channels (business_id, kind, state) values ($1, $2, $3) on conflict (business_id, kind) do nothing",
                          [business_id, kind, form if kind == "form" else "off"])


async def subscribe(q, business_id, tenant_id, plan_code, plan_version, first_day, billing_day):
    await q.query(
        """insert into subscriptions (business_id, tenant_id, plan_code, plan_version, activation_date, billing_day)
           values ($1, $2, $3, $4, $5, $6)""", [business_id, tenant_id, plan_code, plan_version, first_day, billing_day])


async def add_business(q, tenant_id, business: NewBusiness):
    [new] = await q.query("insert into businesses (tenant_id, name, time_zone) values ($1, $2, $3) returning id",
                          [tenant_id, business.name, business.timeZone])
    return new["id"]


async def add_user(q, email, name, role, tenant_id=None):
    [new] = await q.query("insert into users (email, name, role, tenant_id) values ($1, $2, $3, $4) returning id",
                          [email, name, role, tenant_id])
    return new["id"]


async def change_plan(q, caller, business_id, plan_code):
    """Moves a business to the newest version of a live plan. Screens an admin closed stay closed where it still opens them."""
    plan = await latest_plan(q, plan_code)
    [sub] = await q.query("select plan_code, plan_version, closed_screens from subscriptions where business_id = $1 for update", [business_id])
    if (sub["plan_code"], sub["plan_version"]) == (plan["code"], plan["version"]):
        raise invalid("planCode", "This business is already on that plan.")
    opens = plan_screens(plan["code"])
    await q.query(
        "update subscriptions set plan_code = $2, plan_version = $3, closed_screens = $4, updated_at = now() where business_id = $1",
        [business_id, plan["code"], plan["version"], [s for s in sub["closed_screens"] if s in opens]])
    await add_channels(q, business_id, plan["code"])
    await log_activity(q, "subscription.plan_changed", business_id, actor_id=caller.user["id"], entity_type="business",
                       entity_id=business_id, fromVersion=sub["plan_version"], toVersion=plan["version"],
                       **{"from": sub["plan_code"], "to": plan["code"]})


async def publish_faqs(q, caller, business_id, items, approver, **details):
    """A new live version of a business's FAQs; older versions are kept."""
    [new] = await q.query(
        """insert into faq_sets (business_id, version, approver_name, created_by)
           values ($1, (select coalesce(max(version), 0) + 1 from faq_sets where business_id = $1), $2, $3) returning id, version""",
        [business_id, approver, caller.user["id"]])
    for i, item in enumerate(items, 1):
        await q.query("insert into faqs (faq_set_id, position, question, answer) values ($1, $2, $3, $4)",
                      [new["id"], i, item["question"], item["answer"]])
    await log_activity(q, "faq.published", business_id, actor_id=caller.user["id"], entity_type="faq_set", entity_id=new["id"],
                       version=new["version"], items=len(items), **details)


async def activate(q, caller, tenant_id, businesses, request_id, now):
    """The owner's setup is approved: the FAQs go live, the plan's channels switch on, and the account is active from today."""
    [tenant] = await q.query("select status from tenants where id = $1 for update", [tenant_id])
    if tenant["status"] != "onboarding":
        raise invalid("decision", "This account is no longer setting up. Reject the request.")
    days = []
    for b in businesses:
        business = b["businessId"]
        await publish_faqs(q, caller, business, b["faqs"], caller.user["name"], requestId=request_id)
        [zone] = await q.query("select time_zone from businesses where id = $1", [business])
        days.append(today_in(zone["time_zone"], now))
        await q.query("update subscriptions set activation_date = $2, updated_at = now() where business_id = $1", [business, days[-1]])
        for c in await q.query("update channels set state = 'on', updated_at = now() where business_id = $1 and state = 'off' returning kind",
                               [business]):
            await log_activity(q, "channel.state_changed", business, actor_id=caller.user["id"], entity_type="channel", kind=c["kind"],
                               **{"from": "off", "to": "on"})
    await q.query("update tenants set status = 'active', activation_date = $2 where id = $1", [tenant_id, days[0]])
    await log_activity(q, "tenant.activated", tenant_id=tenant_id, actor_id=caller.user["id"], entity_type="tenant", entity_id=tenant_id,
                       requestId=request_id, **{"from": "onboarding", "to": "active"})
