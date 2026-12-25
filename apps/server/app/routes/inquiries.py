"""POST /api/inquiries (docs/api.md): the website's inquiry and complaint forms and the chat widget's contact form.
Public. One submission makes one lead: the same key, or the same contact and request within a day, gets the first
lead back with 200. A filled spam trap gets a dummy reference and stores nothing."""

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Request, Response
from pydantic import Field

from ..activity import log_activity
from ..auth.guard import Caller, guard
from ..errors import ApiError
from ..forms import Consent, Contact, Id, choice, optional, spam_trap_filled, text, validated
from ..forms import Request as RequestText
from ..notifications import enqueue_notifications, staff_of
from ..sales import record_enquiry
from ..shared import DATA
from ..when import next_business_day, today_in

router = APIRouter()
PACKAGES = [*DATA["PLAN_CODES"], *(o["code"] for o in DATA["GROWTH_OFFERS"])]


class Inquiry(Contact):
    businessName: optional(text(1, 120)) = None
    package: optional(choice(PACKAGES, "Choose a listed package.")) = None
    request: RequestText
    consent: Consent
    idempotencyKey: Id
    siteKey: Annotated[str, Field(min_length=8, max_length=64)] | None = None  # the chat widget's form: its business gets the lead
    complaintTopic: choice(DATA["COMPLAINT_TOPICS"], "Choose what it is about.") | None = None
    origin: Any = None  # where the visitor came from (sales.clean_origin); never a reason to refuse


def _request_text(body: Inquiry):
    words = f"Complaint ({body.complaintTopic}): {body.request}" if body.complaintTopic else body.request
    return (f"{words}\n\nBusiness: {body.businessName}" if body.businessName else words)[:1000]


def _next_action(body: Inquiry, channel):
    if body.complaintTopic:
        return DATA["COMPLAINT_NEXT_ACTION"]
    if body.package:
        return f"Discuss package: {body.package}"
    return "Reply to chat request" if channel == "chat" else "Reply to inquiry"


@router.post("/api/inquiries", status_code=201)
async def inquiry(request: Request, response: Response,
                  _: Annotated[Caller, guard("visitor", cross_site=True, rate="inquiry", max_bytes=16 * 1024)]):
    raw = await request.body()
    if spam_trap_filled(raw):
        return {"leadId": str(uuid.uuid4()), "reference": "PL-000000"}
    body, state = validated(Inquiry, raw), request.app.state
    own = state.settings.business_id
    business_id, channel = own, "web_form"
    if body.siteKey:
        rows = await state.db.query("select business_id from channels where kind = 'web_chat' and site_key = $1", [body.siteKey])
        if not rows:
            raise ApiError(404)
        business_id, channel = rows[0]["business_id"], "chat"

    words = _request_text(body)
    async with state.db.transaction() as tx:
        [business] = await tx.query("select time_zone from businesses where id = $1", [business_id])
        due = next_business_day(today_in(business["time_zone"], state.settings.now()))
        first = await tx.query("select id, ref from leads where idempotency_key = $1", [body.idempotencyKey]) or await tx.query(
            """select id, ref from leads where business_id = $1 and channel = $2 and request = $3
                  and ((contact_email is not null and contact_email = $4) or (contact_phone is not null and contact_phone = $5))
                  and created_at >= now() - interval '24 hours' order by created_at limit 1""",
            [business_id, channel, words, body.email, body.phone])
        made = first or await tx.query(
            """insert into leads (business_id, channel, contact_name, contact_email, contact_phone, request, status, next_action, due_date,
                                  idempotency_key)
               values ($1, $2, $3, $4, $5, $6, 'new', $7, $8, $9) on conflict (idempotency_key) do nothing returning id, ref""",
            [business_id, channel, body.name, body.email, body.phone, words, _next_action(body, channel), due, body.idempotencyKey])
        if not made:  # the same key arrived twice at the same moment
            first = made = await tx.query("select id, ref from leads where idempotency_key = $1", [body.idempotencyKey])
        [lead] = made
        if not first:
            if business_id == own and not body.complaintTopic:  # a complaint is not a sale
                await record_enquiry(tx, lead["id"], "deskavo", body.origin, channel)
            await log_activity(tx, "lead.created", business_id, entity_type="lead", entity_id=lead["id"], channel=channel,
                               package=body.package)
            await enqueue_notifications(tx, await staff_of(tx, business_id), "lead.new", lead["id"], business_id)
            if state.lead_mailer and business_id == own:
                await state.lead_mailer.enqueue(tx, lead["id"], business_id, "inquiry")
    if first:
        response.status_code = 200
    else:
        state.notifier.kick()
        if state.lead_mailer:
            state.lead_mailer.kick()
    return {"leadId": lead["id"], "reference": lead["ref"]}
