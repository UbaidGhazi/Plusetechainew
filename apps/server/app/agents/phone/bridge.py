"""Live voice bridge. One phone call = one media stream socket from the phone company + one Deepgram Voice Agent socket:

    phone  {event: media, media: {payload: base64 μ-law 8 kHz}}  ──►  Deepgram (raw binary frames)
    phone  ◄── {event: media, ...} ◄──  Deepgram binary audio (μ-law 8 kHz)
    Deepgram UserStartedSpeaking  ──►  phone {event: clear}   (the caller talks over the agent)
    Deepgram FunctionCallRequest  ──►  hooks.function_call  ──►  FunctionCallResponse

Twilio and Telnyx send the same messages, except that Telnyx's start has no streamSid, and what identifies the call may
come in the stream's URL (url_parameters) instead of customParameters.

The bridge knows nothing about businesses or leads: the hooks (call.py) decide everything. No audio is stored; the
transcript is kept in memory for hooks.ended and then dropped. All hooks are coroutines:

  start(call_sid, parameters, transcript)  -> (settings, context), or None to refuse the stream
  function_call(name, args, context)       -> {content, after?: "hangup" | "transfer"}
  hangup(context)                          ends the phone call (after the goodbye has played)
  transfer(context)                        hands the call to a person (after "connecting you" has played)
  failed(context)                          what the caller hears when the agent cannot go on
  ended(context, transcript, reason)       after the call, once

If the agent is slow to answer, it says it is checking (FILLERS). When nobody has said anything for a few seconds (the caller's
words or the answer got lost, or the caller is waiting), it speaks up (MISSED, STILL_THERE); if even that brings nothing back, the
connection to the agent is dead and the caller is put through to a fresh one (hooks.failed). A call lasts at
most max_seconds: a minute before, the agent says time is nearly up; at the limit it says goodbye and the call ends. Keypad
0 tells the agent the caller wants a person.
"""

import asyncio
import base64
import json
import re
import ssl
from functools import cache

from websockets.asyncio.client import connect

from ...background import error_code, log, start

DEEPGRAM_AGENT_URL = "wss://agent.deepgram.com/v1/agent/converse"
MAX_QUEUED_FRAMES = 100  # about 2 seconds of caller audio while Deepgram is being set up
AFTER_MARK = "deskavo-after"
WARN_BEFORE_SECONDS = 60
GREETING_MAX_SECONDS = 15  # the caller is always heard again after this
QUIET = b"\xff"  # mu-law silence
A_WORD_SECONDS = 0.24  # this much sound from the caller is a word, not a click
# How much of the usual wait is left when the caller's words seem lost. With less, words that are only late are asked for again.
LOST = 0.65
ECHO_SECONDS = 0.4  # the agent's own voice may still come back from the caller's phone
FILLERS = ["One moment, please.", "Just a second, let me check."]
MISSED = "Sorry, I missed that. Could you say it again, please?"
STILL_THERE = "Are you still there? Take your time, I am listening."
REFUSED = "INJECT_AGENT_MESSAGE"  # how the codes of Deepgram's warnings about a refused message begin
MAX_NUDGES = 2  # in a row, without a word from the caller
# Deepgram's inline pronunciation, \{"word": "X", "pronounce": "…"\}: the transcript keeps the word.
PRONOUNCED = re.compile(r'\\?\{\s*"word":\s*"([^"]*)",\s*"pronounce":\s*"[^"]*"\s*\\?\}')
TIME_NEARLY_UP = "Just so you know, we are nearly out of time on this call. Is there anything else I can quickly help you with?"
TIME_UP = "We have reached the time limit for this call. Thank you for calling Deskavo, and goodbye."
PRESSED_ZERO = "(The caller pressed 0 on the keypad: they want to talk to a person.)"


def _is_speech(frame):
    """Whether a piece of the caller's mu-law sound is loud enough to be someone talking (or a noise as loud as that)."""
    return sum(b & 0x7F < 0x50 for b in frame) > len(frame) / 16


@cache
def _tls():
    return ssl.create_default_context()  # reading the certificates takes a moment: once, not in every call


async def open_deepgram(api_key):
    """The socket to Deepgram's Voice Agent API. It is kept open with KeepAlive messages, not pings. When the line to
    Deepgram is slow for a moment, sound waits in the buffer (1 MB is two minutes): sending never holds up the call."""
    for wait in (4, 10):
        try:
            return await connect(DEEPGRAM_AGENT_URL, additional_headers={"Authorization": f"Token {api_key}"}, ssl=_tls(), compression=None,
                                 ping_interval=None, open_timeout=wait, write_limit=2**20, max_queue=None)
        except (OSError, TimeoutError) as err:
            if wait == 10:
                raise
            log.warning("voice: connecting to the agent again (%s)", error_code(err))


def _json(text):
    try:
        out = json.loads(text)
    except (TypeError, ValueError):
        return {}
    return out if isinstance(out, dict) else {}


class Bridge:
    """One call. phone: the phone company's socket (a Starlette WebSocket); open_agent() -> the agent's socket."""

    def __init__(self, phone, open_agent, hooks, url_parameters=None, keep_alive=8, hangup_timeout=10, filler_after=2.5, max_seconds=600,
                 whole_greeting=False, quiet_after=5):
        self.phone, self.open_agent, self.hooks = phone, open_agent, hooks
        self.url_parameters = url_parameters or {}
        self.keep_alive, self.hangup_timeout, self.filler_after, self.max_seconds = keep_alive, hangup_timeout, filler_after, max_seconds
        self.agent = self.context = self.settings = None  # settings hold the prompt: kept apart from what the hooks see
        self.quiet_after = quiet_after
        self.loud_at = 0  # when the caller last made a sound
        self.agent_at = self.nudged_at = 0  # when the agent's socket last sent anything, and when we last asked it to speak up
        self.owed = False  # the caller made a sound, and no answer to it has started
        # Seconds of sound since the agent spoke; LOST when the caller spoke (or cut the agent off) and no words came of it.
        self.sound, self.lost = 0, 0
        self.nudges, self.asked_at, self.slowest = 0, None, 0
        self.stream = {}  # streamSid, for a phone company that uses one
        self.started = self.ready = self.done = False
        self.after = None  # "hangup" | "transfer", run once the agent's last words have played
        self.ending = None  # why the bridge itself is ending the call; what the sockets then report does not change it
        self.time_is_up = False
        self.timers = {}
        self.fillers_said, self.filler_playing = 0, False
        self.queued, self.transcript, self.cancelled = [], [], set()
        # whole_greeting: who is calling is always told so. A "hello?" said into the first silence does not cut it off.
        self.greeting, self.greeting_ends = whole_greeting, 0
        self.plays_until = self.interrupted = 0

    async def run(self):
        """Until the phone company closes the stream."""
        try:
            while (message := await self.phone.receive())["type"] != "websocket.disconnect":
                if not self.done:
                    await self._from_phone(_json(message.get("text")))
            # A hang-up comes with a stop message first; without one the connection itself broke.
            if not self.done and self.context:
                log.warning("voice: the call's audio connection closed without a stop (%s)", message.get("code"))
        finally:
            self._finish("connection_lost")

    # ---- small helpers ----

    def _in_greeting(self):
        """Whether the caller still hears the greeting (or waits for it): until then their sound does not reach the agent."""
        if self.greeting and self.greeting_ends and asyncio.get_running_loop().time() > self.greeting_ends:
            self.greeting = False
        return self.greeting

    def _playing(self, size):
        """The agent's voice comes faster than it plays: when the caller has heard it follows from its length."""
        rate = ((self.settings.get("audio") or {}).get("output") or {}).get("sample_rate") or 8000
        self.plays_until = max(self.plays_until, asyncio.get_running_loop().time()) + size / rate
        if self._in_greeting():
            self.greeting_ends = self.plays_until + 0.8
        if not self.filler_playing:
            self.owed, self.lost = False, 0
            self.sound = 0
            if self.asked_at:
                self.slowest, self.asked_at = max(self.slowest, asyncio.get_running_loop().time() - self.asked_at), None
        self._watch_silence()

    def _watch_silence(self, wait=None):
        """Starts the wait again: a caller who has just been asked something gets a little longer than one who waits for us. When their
        words were lost the wait is short. (Deepgram ends a turn after 3 seconds of silence: it is just longer.)"""
        still_playing = max(0, self.plays_until - asyncio.get_running_loop().time())
        self._later("quiet", still_playing + (wait or self.quiet_after * (self.lost or (1 if self.owed else 1.6))), self._quiet)

    def _heard_sound(self, frame):
        """The caller spoke after the agent did. If no words come of it, the agent asks again soon, not after a long silence."""
        now = asyncio.get_running_loop().time()
        self.loud_at = now
        if not self.ready or self.owed or self._in_greeting() or now < self.plays_until + ECHO_SECONDS:
            return
        self.sound += len(frame) / (((self.settings.get("audio") or {}).get("input") or {}).get("sample_rate") or 8000)
        if self.sound >= A_WORD_SECONDS:
            self.owed, self.lost = True, LOST
            self._watch_silence()

    def _refused(self):
        """Deepgram did not say our words, as someone was speaking."""
        self.filler_playing = False
        self.nudges = max(0, self.nudges - 1)
        self._watch_silence(self.quiet_after / 3)

    async def _quiet(self):
        if self.done or self.after:
            return
        if self.agent_at < self.nudged_at:  # not even a refusal came back
            await self._fail("agent_silent")
            return
        if self.nudges >= MAX_NUDGES:
            return
        self.owed = self.owed or self.loud_at > self.plays_until  # they did answer, but it was not heard (a short word)
        wait = self.quiet_after * (self.lost or 1)
        if (heard := asyncio.get_running_loop().time() - self.loud_at) < wait:
            self._watch_silence(wait - heard)  # they are talking: never spoken over
            return
        self.nudges, self.nudged_at = self.nudges + 1, asyncio.get_running_loop().time()
        log.info("voice: the line was quiet, so the agent spoke up (%s)", "an answer was missing" if self.owed else "waiting for the caller")
        self._watch_silence(self.quiet_after)
        await self._say(MISSED if self.owed else STILL_THERE)

    def _later(self, name, seconds, work):
        """Runs work() after some seconds, unless the timer is stopped or started again first."""
        self._stop(name)
        self.timers[name] = asyncio.get_running_loop().call_later(seconds, lambda: start(work(), "voice: call timer"))

    def _stop(self, name):
        if timer := self.timers.pop(name, None):
            timer.cancel()

    async def _to_agent(self, message):
        try:
            await self.agent.send(message if isinstance(message, bytes) else json.dumps(message, ensure_ascii=False))
        except Exception:
            pass  # closed: the loop reading from it notices and ends the call

    async def _to_phone(self, event, **more):
        try:
            await self.phone.send_text(json.dumps({"event": event, **self.stream, **more}))
        except Exception:
            pass  # closed: run() notices

    async def _close_phone(self):
        try:
            await self.phone.close()
        except Exception:
            pass  # already closed

    def _say(self, message, **more):
        return self._to_agent({"type": "InjectAgentMessage", "message": message, **more})

    # ---- how a call ends ----

    def _finish(self, reason):
        if self.done:
            return
        self.done = True
        for name in list(self.timers):
            self._stop(name)
        if self.agent:
            start(self.agent.close(), "voice: closing the agent")
        if self.context:
            log.info("voice: call ended (%s); the agent was interrupted %d times, its slowest answer took %.1f s",
                     self.ending or reason, self.interrupted, self.slowest)
            start(self.hooks.ended(self.context, list(self.transcript), self.ending or reason), "voice: after-call work")

    async def _fail(self, reason):
        if self.done or self.ending:
            return
        log.warning("voice: agent stopped (%s)", reason)
        self.ending = reason
        try:
            await self.hooks.failed(self.context)
        except Exception as err:
            log.warning("voice: could not reach the caller after a failure (%s)", error_code(err))
            await self._close_phone()  # the phone company then goes on to what follows the stream
        self._finish(reason)

    async def _run_after(self):
        if self.done or not self.after:
            return
        self._stop("hangup")
        kind, self.after = self.after, None
        self.ending = "transferred" if kind == "transfer" else "time_limit" if self.time_is_up else "agent_hung_up"
        try:
            await getattr(self.hooks, kind)(self.context)
        except Exception as err:
            log.warning("voice: %s did not work (%s)", kind, error_code(err))
            if kind == "transfer":
                self.ending = "transfer_failed"
                await self._close_phone()  # not left in silence: what follows the stream brings the agent back
        self._finish(self.ending)

    def _end_with(self, after):
        self.after = after
        self._later("hangup", self.hangup_timeout, self._run_after)  # in case the last words never finish playing

    async def _time_up(self):
        if not self.done and not self.after:
            self.time_is_up = True
            self._end_with("hangup")
            await self._say(TIME_UP)

    # ---- the agent ----

    async def _filler(self):
        if not self.done and not self.after:
            self.filler_playing = True
            message = FILLERS[self.fillers_said % len(FILLERS)]
            self.fillers_said += 1
            await self._say(message, behavior="queue")

    async def _keep_alive(self):
        await self._to_agent({"type": "KeepAlive"})
        if not self.done:
            self._later("keep_alive", self.keep_alive, self._keep_alive)

    async def _function_calls(self, functions):
        for f in functions:
            if f.get("client_side") is False:
                continue  # Deepgram runs server-side functions itself
            try:
                result = await self.hooks.function_call(f.get("name"), _json(f.get("arguments")), self.context)
            except Exception as err:
                log.warning("voice: action failed (%s)", error_code(err))
                result = {"content": "Sorry, that did not work. Offer to take a message so the team can call back."}
            if self.done or f.get("id") in self.cancelled:
                continue
            await self._to_agent({"type": "FunctionCallResponse", "id": f.get("id"), "name": f.get("name"), "content": result["content"]})
            if result.get("after"):
                self._end_with(result["after"])

    async def _from_agent(self, data):
        self.agent_at = asyncio.get_running_loop().time()
        if isinstance(data, bytes):
            self._stop("filler")
            self._playing(len(data))
            await self._to_phone("media", media={"payload": base64.b64encode(data).decode()})
            return
        message = _json(data)
        match message.get("type"):
            case "Welcome":
                await self._to_agent(self.settings)
            case "SettingsApplied":
                while self.queued:
                    await self._to_agent(self.queued.pop(0))
                self.ready = True
            case "UserStartedSpeaking":
                self._stop("filler")
                if not self._in_greeting():
                    now = asyncio.get_running_loop().time()
                    self.interrupted += now < self.plays_until
                    self.plays_until, self.owed, self.lost = now, True, LOST
                    self._watch_silence()
                    await self._to_phone("clear")
            case "ConversationText":
                caller = message.get("role") == "user"
                if message.get("content"):
                    text = PRONOUNCED.sub(r"\1", str(message["content"]))[:1000]
                    self.transcript.append({"role": "caller" if caller else "agent", "text": text})
                if caller:  # they have finished a turn: if no answer starts soon, say something short
                    self._later("filler", self.filler_after, self._filler)
                    self.nudges, self.owed, self.lost, self.asked_at = 0, True, 0, asyncio.get_running_loop().time()
                    self._watch_silence()
            case "FunctionCallRequest":
                self._stop("filler")  # it would only be said after the answer
                start(self._function_calls(message.get("functions") or []), "voice: actions")
            case "FunctionCallCancelled":
                self.cancelled.update(f.get("id") for f in message.get("functions") or [])
            case "AgentAudioDone":
                if self.filler_playing:
                    self.filler_playing = False  # the filler has been said, not the goodbye
                elif self.after:
                    # The phone company sends the mark back once the agent's last words have played to the caller.
                    await self._to_phone("mark", mark={"name": AFTER_MARK})
            case "InjectionRefused":
                self._refused()
            case "Warning" | "Error" as kind:
                code = message.get("code")
                log.warning("voice: agent %s %s %s", kind.lower(), code or "", str(message.get("description") or "")[:160])
                if str(code).startswith(REFUSED):
                    self._refused()
                if kind == "Error":
                    await self._fail(f"agent_error:{code or 'unknown'}")

    async def _start(self, message):
        parameters = {**self.url_parameters, **(message.get("customParameters") or message.get("custom_parameters") or {})}
        try:
            setup = await self.hooks.start(message.get("callSid"), parameters, self.transcript)
        except Exception as err:
            log.warning("voice: the call could not start (%s)", error_code(err))
            setup = None
        if not setup or self.done:
            await self._close_phone()
            return
        self.settings, self.context = setup
        try:
            self.agent = await self.open_agent()
        except Exception:
            await self._fail("agent_unreachable")
            return
        if self.done:  # the caller hung up meanwhile
            await self.agent.close()
            return
        self.greeting_ends = asyncio.get_running_loop().time() + GREETING_MAX_SECONDS  # until its sound tells better
        self._later("keep_alive", self.keep_alive, self._keep_alive)
        self._later("warning", max(0, self.max_seconds - WARN_BEFORE_SECONDS), lambda: self._say(TIME_NEARLY_UP))
        self._later("limit", self.max_seconds, self._time_up)
        try:
            async for data in self.agent:
                if self.done:
                    return
                await self._from_agent(data)
        except Exception as err:
            log.warning("voice: the agent's connection broke (%s)", error_code(err))
        await self._fail("agent_closed")

    # ---- the phone ----

    async def _from_phone(self, message):
        match message.get("event"):
            case "start" if not self.started:
                self.started = True
                begin = message.get("start") or {}
                if begin.get("streamSid"):
                    self.stream = {"streamSid": begin["streamSid"]}
                start(self._start(begin), "voice: call")
            case "media" if payload := (message.get("media") or {}).get("payload"):
                frame = base64.b64decode(payload + "=" * (-len(payload) % 4))
                if _is_speech(frame):
                    self._heard_sound(frame)
                if self._in_greeting():
                    frame = QUIET * len(frame)
                if self.ready:
                    await self._to_agent(frame)
                elif len(self.queued) < MAX_QUEUED_FRAMES:
                    self.queued.append(frame)
            case "dtmf" if (message.get("dtmf") or {}).get("digit") == "0" and self.ready and not self.after:
                await self._to_agent({"type": "InjectUserMessage", "content": PRESSED_ZERO})
            case "mark" if (message.get("mark") or {}).get("name") == AFTER_MARK:
                await self._run_after()  # before a stop that may follow at once
            case "stop":
                self._finish("caller_hung_up")
