"""The receptionist's side of each call: the hooks the voice bridge calls, and the TwiML the phone routes answer with.
Phone numbers and transcripts never go to the logs."""

import asyncio
import re
import uuid
from dataclasses import dataclass
from typing import Any, Callable
from urllib.parse import quote

from ...clock import iso
from . import phones
from .actions import Actions
from .bridge import open_deepgram
from .call_leads import PhoneCall
from .numbers import callback_number
from .receptionist import (
    BROWSER_RATE,
    DEFAULT_VOICE,
    PHONE_RATE,
    VOICE_KEYS,
    agent_name,
    greeting_for,
    knowledge_for_call,
    receptionist_prompt,
    receptionist_settings,
    voice_model,
)
from .summary import AfterCall

STREAM_PATH = "/api/voice/stream"
KNOWLEDGE_TTL_MS = 5 * 60_000
TRANSFER_TOKEN_TTL_MS = 3 * 3600_000
LIVE_SECONDS = 2 * 60
CALLS_PER_HOUR = 5


@dataclass
class PhoneAgent:
    """Settings of the AI receptionist."""

    secret: str  # signs our call tokens
    deepgram_key: str = ""
    http: Any = None
    phone: phones.Phone | None = None  # None: only the admin's browser test phone reaches the agent
    public_url: str = ""
    model: str | None = None
    voice: str | None = None  # a Deepgram voice, when no voice is picked in the dashboard
    staff_number: str | None = None  # rings when a caller wants a person
    blocked_numbers: tuple = ()
    summary_model: Any = None
    max_seconds: int = 600
    open_agent: Callable | None = None  # tests


class Receptionist:
    def __init__(self, db, knowledge, business_id, settings: PhoneAgent, notifier, lead_mailer, now):
        self.db, self.knowledge, self.business_id, self.settings, self.now = db, knowledge, business_id, settings, now
        self.phone = settings.phone
        self.actions = Actions(db, notifier, lead_mailer, now)
        self.after_call = AfterCall(db, settings.summary_model, notifier, lead_mailer)
        self.public_url = settings.public_url.rstrip("/")
        self.stream_url = re.sub("^http", "ws", self.public_url) + STREAM_PATH if self.public_url else None
        self.can_take_calls = bool(self.phone and self.stream_url)
        self._facts = (None, "")
        self._samples = {}  # voice -> MP3 of the greeting
        self._live = {}  # call -> its transcript and voice, so a dropped call can carry on (memory only)
        self._taken = {}  # call -> when it can be forgotten: a person pressed 1 to take the transfer
        self._used = {}  # Telnyx stream token -> when it can be forgotten

    async def open_agent(self):
        return await (self.settings.open_agent() if self.settings.open_agent else open_deepgram(self.settings.deepgram_key))

    # ---- tokens, and what the phone company is told to do ----

    def _token(self, ttl_ms=2 * 60_000, **payload):
        return phones.sign_call_token(self.settings.secret, payload, self.now(), ttl_ms)

    def verify_token(self, token):
        return phones.verify_call_token(self.settings.secret, token, self.now())

    def test_token(self):
        """A one-off token for the admin's browser test phone."""
        return self._token(c=f"test-{uuid.uuid4()}", t=1)

    def _url(self, step, **payload):
        return f"{self.public_url}/api/voice/{self.phone.name}/{step}?token={quote(self._token(TRANSFER_TOKEN_TTL_MS, **payload), '')}"

    def stream_twiml(self, call_sid, account_sid, caller, resume=None, voice=None):
        """For a new call, or a caller coming back after an unanswered transfer or a dropped line."""
        about = {"c": call_sid, "f": caller, **({"v": voice} if voice else {})}
        dropped = None if resume == "dropped" else self._url("dropped", **about)
        account = {"a": account_sid} if self.phone.name == "telnyx" else {}
        token = self._token(**about, **account, **({"r": resume} if resume else {}))
        return self.phone.stream(self.stream_url, token, dropped)

    def briefing_twiml(self, payload):
        """For the staff member who picks up: the reason, then "press 1"."""
        return phones.briefing(payload.get("w"), self._url("accept", c=payload["c"]))

    def _forget_old(self, kept):
        for key in [k for k, until in kept.items() if until < self.now()]:
            del kept[key]

    def take(self, call_sid):
        """The staff member pressed 1."""
        self._forget_old(self._taken)
        self._taken[call_sid] = self.now() + TRANSFER_TOKEN_TTL_MS

    def was_taken(self, call_sid):
        return call_sid in self._taken

    async def call_allowed(self, caller):
        """Not a blocked number, and at most CALLS_PER_HOUR calls from it in the last hour (stops a robocall from running
        up minutes)."""
        number = re.sub(r"[^0-9+]", "", caller or "")
        if not number:
            return True
        if number.lstrip("+") in [n.lstrip("+") for n in self.settings.blocked_numbers]:
            return False
        [r] = await self.db.query("select count(*) as n from receptionist_calls where caller_phone = $1 and started_at > $2",
                                  [number, iso(self.now() - 3600_000)])
        return r["n"] < CALLS_PER_HOUR

    # ---- the voices ----

    async def _pick_voice(self, carried):
        """A caller back from an unanswered transfer keeps their voice (carried in the token). When the voices take turns,
        one update hands out the next, so two calls at once never get the same turn."""
        if voice_model(carried):
            return carried
        # Until an admin saves a setting, all the voices take turns.
        await self.db.query(
            """insert into receptionist_settings (business_id, mode, voice, rotation) values ($1, 'turns', 'helena', $2)
               on conflict (business_id) do nothing""", [self.business_id, VOICE_KEYS])
        turn = await self.db.query(
            """update receptionist_settings set next_turn = next_turn + 1
                where business_id = $1 and mode = 'turns' and cardinality(rotation) > 0
                returning rotation[((next_turn - 1) % cardinality(rotation)) + 1] as voice""", [self.business_id])
        [row] = turn or await self.db.query("select voice from receptionist_settings where business_id = $1", [self.business_id])
        return row["voice"]

    async def voice_sample(self, key):
        """An MP3 of the voice saying the greeting, from Deepgram's text-to-speech; made once per voice."""
        if key not in self._samples:
            model = voice_model(key)
            res = await self.settings.http.post(
                f"https://api.deepgram.com/v1/speak?model={model}&encoding=mp3", timeout=15,
                headers={"Authorization": f"Token {self.settings.deepgram_key}"}, json={"text": greeting_for(None, agent_name(model))})
            res.raise_for_status()
            self._samples[key] = res.content
        return self._samples[key]

    # ---- hooks of the voice bridge ----

    async def _facts_text(self):
        at, text = self._facts
        if at is None or self.now() - at >= KNOWLEDGE_TTL_MS:
            live = await self.knowledge.published(self.business_id)
            text = knowledge_for_call(await self.knowledge.passages(self.business_id, live["version"]) if live else [])
            self._facts = (self.now(), text)
        return text

    def _may_stream(self, token, payload, call_sid):
        if not payload:
            return False
        if payload.get("t"):
            return True
        if not payload.get("a"):
            return payload["c"] == call_sid
        # Telnyx's stream does not name the call as its webhooks do, so its token works only once instead.
        self._forget_old(self._used)
        if token in self._used:
            return False
        self._used[token] = payload["e"]
        return True

    async def start(self, call_sid, parameters, transcript):
        token = parameters.get("token")
        payload = self.verify_token(token)
        if not self._may_stream(token, payload, call_sid):
            return None
        rows = await self.db.query("select hours, time_zone from businesses where id = $1", [self.business_id])
        if not rows:
            return None
        [b] = rows
        sid, caller, resume = payload["c"], payload.get("f"), payload.get("r")
        before = self._live.get(sid) if resume else None  # nothing said before is asked again
        so_far = before["transcript"][-40:] if before else []
        voice = await self._pick_voice(payload.get("v") or (before and before["voice"]))
        model = voice_model(voice) or self.settings.voice or DEFAULT_VOICE
        name = agent_name(model)
        memory = before["memory"] if before else {}
        self._live[sid] = {"transcript": transcript, "voice": voice, "memory": memory}
        transcript.extend(so_far)
        prompt = receptionist_prompt(await self._facts_text(), b["hours"], b["time_zone"], self.now(), name,
                                     sees_number=bool(callback_number(caller)), so_far=so_far)
        rate = BROWSER_RATE if payload.get("t") else PHONE_RATE
        greeting = greeting_for(resume, name, bool(memory.get("known", {}).get("name")))
        return receptionist_settings(prompt, greeting, self.settings.model, model, rate), PhoneCall(
            call_sid=sid, business_id=self.business_id, caller=caller, time_zone=b["time_zone"], hours=b["hours"], started_at=self.now(),
            test=bool(payload.get("t")), can_transfer=bool(self.can_take_calls and self.settings.staff_number),
            second_try=resume == "dropped", account_sid=payload.get("a"), voice=voice, heard=transcript, memory=memory)

    async def function_call(self, name, args, call):
        return await self.actions.run(name, args, call)

    async def _tell_phone(self, call, twiml):
        if self.phone and not call.test:
            await self.phone.update_call(call.call_sid, call.account_sid, twiml)

    async def hangup(self, call):
        await self._tell_phone(call, phones.HANG_UP)

    async def transfer(self, call):
        result = self._url("transfer-result", c=call.call_sid, f=call.caller, **({"v": call.voice} if call.voice else {}))
        # The staff member hears why the caller wants a person before being connected.
        briefing = self._url("briefing", c=call.call_sid, w=call.memory.get("transfer_reason"))
        self._taken.pop(call.call_sid, None)
        await self._tell_phone(call, phones.dial(self.settings.staff_number, result, self.phone.number, briefing))

    async def failed(self, call):
        """Once per call the caller is put back through to a fresh agent; after that, the apology."""
        if self.can_take_calls:
            await self._tell_phone(call, phones.say_and_hang_up(phones.SORRY) if call.second_try else self.stream_twiml(
                call.call_sid, call.account_sid, call.caller, "dropped", call.voice))

    async def ended(self, call, transcript, reason):
        live = self._live.get(call.call_sid)

        def forget():
            if self._live.get(call.call_sid) is live:
                self._live.pop(call.call_sid, None)

        asyncio.get_running_loop().call_later(LIVE_SECONDS, forget)
        await self.after_call.run(call, transcript, reason, self.now())
