"""WhatsApp: the gateway's signed events, and the owner's WhatsApp screen.

POST  /api/whatsapp/events            from apps/whatsapp only (WHATSAPP_WEBHOOK_SECRET signs the exact body)
GET   /api/app/whatsapp               the owner's numbers: linked or not, the QR code to scan, this month's use
PATCH /api/app/whatsapp/{businessId}  { assistant: on | fallback }: who answers. Off is Deskavo's own decision.
"""

import io
from typing import Annotated, Literal
from uuid import UUID

import segno
from fastapi import APIRouter, Request
from fastapi.exceptions import RequestValidationError
from pydantic import AwareDatetime, BaseModel, Field, StringConstraints, TypeAdapter, ValidationError

from ..activity import log_activity
from ..agents.whatsapp.service import UnknownNumber
from ..auth.guard import Caller, guard
from ..clock import iso
from ..errors import ApiError
from ..signing import signature_ok
from ..usage import usage_rows

router = APIRouter()

Digits = Annotated[str, Field(pattern=r"^[0-9]{7,15}$")]


def _text(most, least=1):
    return Annotated[str, Field(min_length=least, max_length=most)]


class Part(BaseModel):
    id: _text(200)
    kind: Literal["text", "voice", "other"]
    text: _text(4000, 0) | None = None
    seconds: Annotated[int, Field(ge=0, le=36_000)] | None = None
    mime: _text(100, 0) | None = None
    audio: _text(4_000_000, 0) | None = None  # a voice note in base64, never stored


class Event(BaseModel):
    id: _text(100)
    channelNumber: Digits
    at: AwareDatetime


class Message(Event):
    type: Literal["message"]
    from_: Digits = Field(alias="from")
    name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] | None = None
    parts: Annotated[list[Part], Field(min_length=1, max_length=30)]


class StaffMessage(Event):
    type: Literal["staff_message"]
    to: Digits


class Connection(Event):
    type: Literal["connection"]
    status: Literal["connected", "reconnecting", "needs_relink"]


class Qr(Event):
    type: Literal["qr"]
    qr: _text(2000)


_EVENT = TypeAdapter(Annotated[Message | StaffMessage | Connection | Qr, Field(discriminator="type")])


@router.post("/api/whatsapp/events")
async def events(request: Request, _: Annotated[Caller, guard("visitor", cross_site=True, rate="events", max_bytes=5_000_000)]):
    state = request.app.state
    secret = state.settings.whatsapp_secret
    if not secret:
        raise ApiError(503, code="whatsapp_not_configured", message="The WhatsApp agent is not set up here.")
    body = await request.body()
    if not signature_ok(secret, body, request.headers.get("x-pulse-wa-signature"), state.settings.now()):
        raise ApiError(401)
    try:
        event = _EVENT.validate_json(body)
    except ValidationError as err:
        raise RequestValidationError([{**e, "loc": ("body", *e["loc"])} for e in err.errors()]) from None
    attempt = request.headers.get("x-pulse-wa-attempt", "")
    try:
        return await state.whatsapp.handle(event, max(1, min(int(attempt), 100)) if attempt.isdigit() else 1)
    except UnknownNumber:
        raise ApiError(404) from None


Owner = Annotated[Caller, guard("owner", screen="whatsapp")]


def _picture(qr):
    out = io.BytesIO()
    segno.make(qr, error="l", micro=False).save(out, kind="svg", border=1, omitsize=True, xmldecl=False, light="#fff")
    return out.getvalue().decode().strip()


@router.get("/api/app/whatsapp")
async def numbers(request: Request, caller: Owner):
    state = request.app.state
    found = await state.db.query(
        """select c.id, c.business_id as "businessId", b.name as "businessName", c.phone_number as "phoneNumber", c.state as assistant,
                  c.link_status as "linkStatus", c.link_seen_at as "linkSeenAt",
                  (select count(*) from leads l where l.business_id = b.id and l.channel = 'whatsapp' and l.status = 'new') as "newLeads"
             from channels c join businesses b on b.id = c.business_id
            where c.kind = 'whatsapp' and c.business_id = any($1::uuid[]) order by b.name""", [caller.business_ids])
    usage = {r["businessId"]: r for r in await usage_rows(state.db, state.settings.now(), [n["businessId"] for n in found])}
    items = []
    for n in found:
        code = None if n["linkStatus"] == "connected" else state.whatsapp.link_codes.get(n["id"])
        used = usage[n["businessId"]]
        items.append({
            **{k: v for k, v in n.items() if k != "id"},
            "qr": {"svg": _picture(code["qr"]), "at": iso(code["at"])} if code else None,
            "conversationsUsed": used["waConversationsUsed"], "conversationsLimit": used["waConversationsLimit"],
        })
    return {"items": items}


class WhoAnswers(BaseModel):
    assistant: Literal["on", "fallback"]


@router.patch("/api/app/whatsapp/{business_id}", status_code=204)
async def who_answers(request: Request, business_id: UUID, body: WhoAnswers, caller: Owner):
    business = str(business_id)
    if not caller.in_scope(business):
        raise ApiError(404)
    async with request.app.state.db.transaction() as tx:
        rows = await tx.query("select id, state from channels where business_id = $1 and kind = 'whatsapp' for update", [business])
        if not rows:
            raise ApiError(404)
        [channel] = rows
        if channel["state"] == "off":
            raise ApiError(409, message="Deskavo has turned WhatsApp off for this business. Contact Deskavo to turn it back on.")
        if channel["state"] != body.assistant:
            await tx.query("update channels set state = $2, updated_at = now() where id = $1", [channel["id"], body.assistant])
            await log_activity(tx, "channel.state_changed", business, actor_id=caller.user["id"], entity_type="channel",
                               entity_id=channel["id"], kind="whatsapp", by="owner", **{"from": channel["state"], "to": body.assistant})
