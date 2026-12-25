"""Signed events of the shared phone line: x-pulse-voice-signature, made with VOICE_WEBHOOK_SECRET (signing.py)."""

from typing import Annotated, Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from ..auth.guard import Caller, guard
from ..errors import ApiError
from ..forms import text, validated
from ..signing import signature_ok

router = APIRouter()
EventId = text(1, 100, pattern=r"[A-Za-z0-9_:.-]+")


class Event(BaseModel):
    id: EventId  # the same when it is sent again
    type: Literal["call.started", "call.input", "call.ended", "session.failed", "usage.reported"]
    callId: EventId
    to: text(0, 30) | None = None  # the number called
    input: Annotated[str, Field(max_length=500)] | None = None  # keys pressed, or what was said
    reason: text(0, 100) | None = None
    seconds: Annotated[int, Field(ge=0, le=86_400)] | None = None  # the phone company's own count


@router.post("/api/voice/events")
async def event(request: Request, _: Annotated[Caller, guard("visitor", cross_site=True, rate="events", max_bytes=16 * 1024)]):
    state = request.app.state
    secret, raw, headers = state.settings.voice_events_secret, await request.body(), request.headers
    if not secret:
        raise ApiError(503, code="voice_not_configured", message="The phone receptionist is not set up here.")
    if not signature_ok(secret, raw, headers.get("x-pulse-voice-signature"), state.settings.now()):
        raise ApiError(401)
    attempt = headers.get("x-pulse-voice-attempt", "")
    told = await state.keypad_line.handle(validated(Event, raw), min(max(int(attempt), 1), 100) if attempt.isdecimal() else 1)
    if told is None:
        raise ApiError(404)
    return told
