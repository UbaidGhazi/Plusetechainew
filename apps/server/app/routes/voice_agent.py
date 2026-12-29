"""The AI receptionist's endpoints. {company} is telnyx or twilio; only the one that is set up answers.

POST /api/voice/{company}/incoming         a call came in -> connect it to the voice bridge
POST /api/voice/{company}/transfer-result  the team's phone answered or not -> hang up, or back to the agent
POST /api/voice/{company}/briefing         what the staff member hears before a transfer connects
POST /api/voice/{company}/accept           the staff member pressed 1 -> connect; anything else -> hang up on them
POST /api/voice/{company}/dropped          the audio broke off mid-call -> back to the agent, once
WS   /api/voice/stream                     the call's audio (agents/phone/bridge.py)

POST /api/admin/voice/test-call            a one-off token for the browser test phone
GET  /api/admin/voice/calls                the latest calls and this month's minutes and cost
GET, PUT /api/admin/voice/settings         one voice for every call, or the ticked voices taking turns
GET  /api/admin/voice/samples/{voice}      a short sample of a voice

Every request from the phone company must carry its valid signature (agents/phone/phones.py). The phone endpoints answer 503
when the voice agent is not set up.
"""

import math
import re
from typing import Annotated, Any
from urllib.parse import parse_qsl

from fastapi import APIRouter, Body, Request, WebSocket
from fastapi.responses import Response
from starlette.background import BackgroundTask

from ..activity import log_activity
from ..agents import pack
from ..agents.phone import phones
from ..agents.phone.bridge import Bridge
from ..agents.phone.call import STREAM_PATH
from ..agents.phone.receptionist import BROWSER_RATE, VOICE_CHOICES, VOICE_KEYS
from ..auth.guard import Caller, guard
from ..background import error_code, log
from ..errors import ApiError

router = APIRouter()
FromPhone = Annotated[Caller, guard("visitor", rate="voice", max_bytes=16_384)]
Admin = Annotated[Caller, guard("admin")]


async def _phone_request(request, company):
    """The receptionist and the posted fields, for a request the phone company really sent."""
    if company not in ("telnyx", "twilio"):
        raise ApiError(404)
    receptionist = request.app.state.receptionist
    if not receptionist or not receptionist.can_take_calls or receptionist.phone.name != company:
        raise ApiError(503)
    body = await request.body()
    fields = dict(parse_qsl(body.decode(errors="replace"), keep_blank_values=True))
    query = request.scope["query_string"].decode()
    url = f"{receptionist.public_url}{request.scope['path']}{f'?{query}' if query else ''}"
    if not receptionist.phone.valid_request(url, request.headers, body, fields, receptionist.now()):
        log.warning("voice: %s request refused (signature)", company)
        raise ApiError(403)
    return receptionist, fields


def _payload(receptionist, request, call_sid=None):
    payload = receptionist.verify_token(request.query_params.get("token"))
    if not payload or (call_sid is not None and payload["c"] != call_sid):
        raise ApiError(403)
    return payload


def _twiml(text, after=None):
    return Response(text, media_type="text/xml; charset=utf-8", background=after)


def _note_transfer(request, action, **details):
    """How a transfer ended, on the Activity page. Written after the phone company has its answer: the caller never waits."""
    state = request.app.state

    async def write():
        try:
            await log_activity(state.db, action, state.settings.business_id, entity_type="call", **details)
        except Exception as err:
            log.warning("voice: a transfer was not noted (%s)", error_code(err))

    return BackgroundTask(write)


@router.post("/api/voice/{company}/incoming")
async def incoming(request: Request, company: str, _: FromPhone):
    receptionist, fields = await _phone_request(request, company)
    call_sid, account_sid, caller = fields.get("CallSid"), fields.get("AccountSid"), fields.get("From")
    if not call_sid or (company == "telnyx" and not account_sid):
        raise ApiError(400)
    if not await receptionist.call_allowed(caller):
        return _twiml(phones.say_and_hang_up(phones.BUSY))
    return _twiml(receptionist.stream_twiml(call_sid, account_sid, caller))


@router.post("/api/voice/{company}/briefing")
async def briefing(request: Request, company: str, _: FromPhone):
    receptionist, _fields = await _phone_request(request, company)
    return _twiml(receptionist.briefing_twiml(_payload(receptionist, request)))


@router.post("/api/voice/{company}/accept")
async def accept(request: Request, company: str, _: FromPhone):
    receptionist, fields = await _phone_request(request, company)
    payload = _payload(receptionist, request)
    if fields.get("Digits") != "1":
        return _twiml(phones.HANG_UP)
    receptionist.take(payload["c"])
    return _twiml(phones.CONNECT, _note_transfer(request, "call.transfer_answered"))


def _back_to_agent(receptionist, fields, payload, resume, after=None):
    return _twiml(receptionist.stream_twiml(fields["CallSid"], fields.get("AccountSid"), payload.get("f"), resume, payload.get("v")), after)


@router.post("/api/voice/{company}/dropped")
async def dropped(request: Request, company: str, _: FromPhone):
    """The call goes on after its audio stream ended without a hang-up: the connection broke."""
    receptionist, fields = await _phone_request(request, company)
    payload = _payload(receptionist, request, fields.get("CallSid", ""))
    log.warning("voice: the audio connection dropped, reconnecting the caller")
    return _back_to_agent(receptionist, fields, payload, "dropped")


@router.post("/api/voice/{company}/transfer-result")
async def transfer_result(request: Request, company: str, _: FromPhone):
    receptionist, fields = await _phone_request(request, company)
    payload = _payload(receptionist, request, fields.get("CallSid", ""))
    # Not the reported status: a voicemail that picked up also counts as "completed" there.
    if receptionist.was_taken(payload["c"]):
        return _twiml(phones.HANG_UP)
    # No answer, busy, voicemail or failed: the caller goes back to the agent, which offers a callback.
    status = fields.get("DialCallStatus", "")
    note = _note_transfer(request, "call.transfer_unanswered",
                          result=status if status in ("no-answer", "busy", "failed", "canceled", "completed") else "unknown")
    return _back_to_agent(receptionist, fields, payload, "no_answer", note)


@router.websocket(STREAM_PATH)
async def stream(socket: WebSocket):
    """Anyone may connect; without a token this server signed, the first message ends it (Receptionist.start)."""
    receptionist = socket.app.state.receptionist
    if not receptionist:
        await socket.close()
        return
    await socket.accept()
    await Bridge(socket, receptionist.open_agent, receptionist, dict(socket.query_params),
                 max_seconds=receptionist.settings.max_seconds, whole_greeting=pack.ON).run()


# ---- the admin's voice page ----

# Estimates only, in USD per started minute (Dec 2026 list prices): Deepgram Voice Agent with its own AI models, and the
# phone company receiving a call on a Canadian local number. Test calls use no phone company.
COST_PER_MINUTE_USD = {"deepgram": 0.075, "twilio": 0.0085}


def _off(message="The voice agent is off. Set DEEPGRAM_API_KEY and VOICE_WEBHOOK_SECRET, then restart the API."):
    return ApiError(503, message=message)


def _cost(phone_minutes, test_minutes):
    usd = (phone_minutes + test_minutes) * COST_PER_MINUTE_USD["deepgram"] + phone_minutes * COST_PER_MINUTE_USD["twilio"]
    return math.floor(usd * 1000 + 0.5) / 1000


def _masked(phone):
    return f"•••• {re.sub(r'[^0-9]', '', phone)[-4:]}" if phone else None


@router.post("/api/admin/voice/test-call")
async def test_call(request: Request, _: Admin):
    receptionist = request.app.state.receptionist
    if not receptionist:
        raise _off()
    return {"token": receptionist.test_token(), "path": STREAM_PATH, "rate": BROWSER_RATE}


@router.get("/api/admin/voice/calls")
async def calls(request: Request, _: Admin):
    business_id = request.app.state.settings.business_id
    if not business_id:
        return {"calls": [], "month": {"calls": 0, "minutes": 0, "estimatedCostUsd": 0}, "rates": COST_PER_MINUTE_USD}
    latest, [m] = await request.app.state.db.together([(
        """select id, call_sid as "callSid", caller_phone as "callerPhone", test, started_at as "startedAt",
                  duration_seconds as "durationSeconds", outcome, end_reason as "endReason", summary, lead_id as "leadId", voice
             from receptionist_calls where business_id = $1 order by started_at desc limit 50""", [business_id],
    ), (
        """select count(*)::int as calls, coalesce(sum(duration_seconds), 0)::int as seconds,
                  coalesce(sum(ceil(duration_seconds / 60.0)) filter (where test), 0)::int as test,
                  coalesce(sum(ceil(duration_seconds / 60.0)) filter (where not test), 0)::int as phone
             from receptionist_calls where business_id = $1 and started_at >= date_trunc('month', now())""", [business_id],
    )])
    for c in latest:
        minutes = math.ceil((c["durationSeconds"] or 0) / 60)
        c["callerPhone"] = _masked(c["callerPhone"])
        c["estimatedCostUsd"] = _cost(0, minutes) if c["test"] else _cost(minutes, 0)
    return {
        "calls": latest,
        "month": {"calls": m["calls"], "minutes": math.ceil(m["seconds"] / 60), "estimatedCostUsd": _cost(m["phone"], m["test"])},
        "rates": COST_PER_MINUTE_USD,
    }


@router.get("/api/admin/voice/settings")
async def voice_settings(request: Request, _: Admin):
    state = request.app.state
    saved = await state.db.query("select mode, voice, rotation from receptionist_settings where business_id = $1",
                                 [state.settings.business_id])
    # No setting saved yet: all four take turns, as the receptionist does (agents/phone/call.py).
    return {**(saved[0] if saved else {"mode": "turns", "voice": "helena", "rotation": VOICE_KEYS}),
            "choices": [{k: v[k] for k in ("key", "name", "description")} for v in VOICE_CHOICES]}


@router.put("/api/admin/voice/settings")
async def save_voice_settings(request: Request, caller: Admin, body: Annotated[dict[str, Any], Body()]):
    business_id = request.app.state.settings.business_id
    if not business_id:
        raise ApiError(503)
    mode, voice, ticked = body.get("mode"), body.get("voice"), body.get("rotation")
    # In the order the voices are listed, whatever order they were ticked.
    rotation = [k for k in VOICE_KEYS if isinstance(ticked, list) and k in ticked]
    wrong = {}
    if mode not in ("one", "turns"):
        wrong["mode"] = ["Choose one voice or take turns."]
    if voice not in VOICE_KEYS:
        wrong["voice"] = ["Choose a voice."]
    if mode == "turns" and len(rotation) < 2:
        wrong["rotation"] = ["Tick at least two voices to take turns."]
    if wrong:
        raise ApiError(422, fieldErrors=wrong)
    saved = {"mode": mode, "voice": voice, "rotation": rotation}
    async with request.app.state.db.transaction() as tx:
        await tx.query(
            """insert into receptionist_settings (business_id, mode, voice, rotation, next_turn, updated_by, updated_at)
               values ($1, $2, $3, $4, 0, $5, now())
               on conflict (business_id) do update set mode = excluded.mode, voice = excluded.voice, rotation = excluded.rotation,
                 next_turn = 0, updated_by = excluded.updated_by, updated_at = now()""",
            [business_id, mode, voice, rotation, caller.user["id"]])
        await log_activity(tx, "receptionist.voice_changed", business_id, actor_id=caller.user["id"], entity_type="business",
                           entity_id=business_id, **saved)
    return saved


@router.get("/api/admin/voice/samples/{voice}")
async def voice_sample(request: Request, voice: str, _: Admin):
    receptionist = request.app.state.receptionist
    if not receptionist:
        raise _off("The voice agent is off. Set DEEPGRAM_API_KEY, then restart the API.")
    if voice not in VOICE_KEYS:
        raise ApiError(404)
    try:
        audio = await receptionist.voice_sample(voice)
    except Exception as err:
        log.warning("voice: no sample (%s)", error_code(err))
        raise ApiError(502, message="Deepgram did not return the sample. Try again.") from None
    return Response(audio, media_type="audio/mpeg", headers={"cache-control": "private, max-age=86400"})
