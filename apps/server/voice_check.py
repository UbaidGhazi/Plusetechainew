"""python voice_check.py --env-file ../../.env [--browser] [calls]: one spoken call after another with the real phone agent.

A made-up caller (a Deepgram voice), who also stops to think in the middle of a sentence, talks to the agent through the same
bridge as a phone call. It prints what was said, how long each answer took and how often the agent spoke over the caller. It
exits 1 when an answer is missing or slow, or the agent speaks over the caller more than once a call. No phone number and no
database: nothing is saved. A call takes about two minutes and is billed by Deepgram like a real one. --browser: with the clearer
sound of the admin's test phone. VOICE_AGENT_MODEL and AGENT_PACK work as on the server.
"""

import asyncio
import base64
import json
import os
import sys
import time

import httpx

from app.__main__ import read_env_file, run, set_up_logs
from app.agents import pack
from app.agents.phone.bridge import Bridge, open_deepgram
from app.agents.phone.receptionist import (
    BROWSER_RATE,
    DEFAULT_VOICE,
    PHONE_RATE,
    agent_name,
    greeting_for,
    receptionist_prompt,
    receptionist_settings,
)
from app.clock import now_ms

HOURS = {day: {"open": "09:00", "close": "17:00"} for day in ("mon", "tue", "wed", "thu", "fri")}
# "|" is where the caller stops to think.
LINES = ["Hi, what does Deskavo do?", "I run a dental clinic, | and we miss a lot of calls in the evening.",
         "Um, | mostly by phone. | How much does it cost?", "Can somebody from your team | call me back?", "My name is | Sam Carter.",
         "My number is four one six, | five five five, | zero one four two.", "No, that's all. Thank you, goodbye."]
THINKING = 0.9  # seconds
RATE = BROWSER_RATE if "--browser" in sys.argv else PHONE_RATE  # bytes a second
FRAME = RATE // 50  # 20 ms
QUIET = b"\xff" * FRAME
BYTES_PER_SECOND = RATE
SLOW = 6  # seconds


class Caller:
    """The phone company's side of the call: plays the caller's lines and hears the agent."""

    def __init__(self):
        self.inbox, self.speech = asyncio.Queue(), bytearray()
        self.heard_until = self.last = None
        self.sounds = []  # when each piece of the agent's voice came, since the last answer
        self.over = False

    def says(self, **message):
        self.inbox.put_nowait({"type": "websocket.receive", "text": json.dumps(message)})

    async def receive(self):
        return await self.inbox.get()

    async def close(self):
        self.over = True
        self.inbox.put_nowait({"type": "websocket.disconnect", "code": 1000})

    async def send_text(self, text):
        message, now = json.loads(text), time.monotonic()
        if message["event"] == "media":
            self.last = now
            self.sounds.append(now)
            self.heard_until = max(now, self.heard_until or 0) + len(base64.b64decode(message["media"]["payload"])) / BYTES_PER_SECOND
        elif message["event"] == "clear":
            self.heard_until = now
        elif message["event"] == "mark":
            asyncio.get_running_loop().call_later(max(0, (self.heard_until or now) - now), lambda: self.says(**message))

    async def microphone(self):
        at = time.monotonic()
        while not self.over:
            sound = bytes(self.speech[:FRAME])
            del self.speech[:FRAME]
            self.says(event="media", media={"payload": base64.b64encode(sound + QUIET[len(sound):]).decode()})
            at += 0.02
            await asyncio.sleep(max(0, at - time.monotonic()))

    async def answer(self, since):
        """(seconds until the agent answered, whether it spoke over the caller), once it has finished; None when it said
        nothing for 20 seconds. since: when the caller stops speaking."""
        while not self.over:
            now = time.monotonic()
            answered = any(t > since for t in self.sounds)
            if (answered and now > self.heard_until + 1.5 and now > self.last + 2.5) or (not answered and now > since + 20):
                break
            await asyncio.sleep(0.05)
        sounds, self.sounds = self.sounds, []
        return next((round(t - since, 1) for t in sounds if t > since), None), any(t < since - 0.2 for t in sounds)


class Hooks:
    def __init__(self, caller, listen=None):
        self.caller, self.transcript, self.listen = caller, [], listen

    async def start(self, call, parameters, transcript):
        self.transcript = transcript
        prompt = receptionist_prompt("", HOURS, "America/Toronto", now_ms(), agent_name(DEFAULT_VOICE))
        settings = receptionist_settings(prompt, greeting_for(None, agent_name(DEFAULT_VOICE)),
                                         os.environ.get("VOICE_AGENT_MODEL"), rate=RATE)
        settings["agent"]["listen"]["provider"] = self.listen or settings["agent"]["listen"]["provider"]
        return settings, {"call": call}

    async def function_call(self, name, args, context):
        if name == "end_call":
            return {"content": "Say goodbye.", "after": "hangup"}
        return {"content": "Not available in this check. Offer to take their name and what it is about."}

    async def hangup(self, context):
        await self.caller.close()

    async def failed(self, context):
        await self.caller.close()

    async def ended(self, context, transcript, reason):
        self.reason = reason


async def one_call(speech, key, listen=None):
    """Whether it went well, and what to print."""
    caller = Caller()
    hooks = Hooks(caller, listen)
    bridge = asyncio.create_task(Bridge(caller, lambda: open_deepgram(key), hooks, whole_greeting=True).run())
    began, answers = time.monotonic(), []
    caller.says(event="start", start={"callSid": "check"})
    microphone = asyncio.create_task(caller.microphone())
    await caller.answer(began)
    for sound in speech:
        if caller.over:
            break
        caller.speech.extend(sound)
        answers.append(await caller.answer(time.monotonic() + len(sound) / BYTES_PER_SECOND))
    if not caller.over:
        caller.says(event="stop")
        await asyncio.sleep(0.5)
        await caller.close()
    await asyncio.gather(bridge, microphone)
    delays, over = [d for d, _ in answers], sum(o for _, o in answers)
    lines = [f"  {turn['role']}: {turn['text']}" for turn in hooks.transcript]
    lines += [f"  ended: {hooks.reason}", f"  seconds until each answer: {delays}, spoke over the caller: {over}"]
    # The last answer is the goodbye, which the agent may leave to the caller.
    return len(delays) == len(LINES) and all(d is not None and d < SLOW for d in delays[:-1]) and over <= 1, lines


async def spoken(http, key, line):
    """A line as phone sound, with the pauses in it."""
    parts = []
    for part in line.split("|"):
        r = await http.post(f"https://api.deepgram.com/v1/speak?model=aura-2-orion-en&encoding=mulaw&sample_rate={RATE}&container=none",
                            headers={"Authorization": f"Token {key}"}, json={"text": part.strip()})
        parts.append(r.raise_for_status().content)
    return (QUIET * int(THINKING * 50)).join(parts)


async def main():
    set_up_logs()
    if "--env-file" in sys.argv:
        read_env_file(sys.argv[sys.argv.index("--env-file") + 1])
    pack.switch(os.environ.get("AGENT_PACK"))
    key = os.environ["DEEPGRAM_API_KEY"]
    calls = int(sys.argv[-1]) if sys.argv[-1].isdigit() else 1
    async with httpx.AsyncClient(timeout=30) as http:
        speech = [await spoken(http, key, line) for line in LINES]
    good = 0
    for n in range(calls):
        well, lines = await one_call(speech, key)
        print(f"call {n + 1}", *lines, sep="\n", flush=True)
        good += well
    print(f"{good} of {calls} calls went well")
    sys.exit(good < calls)


if __name__ == "__main__":
    run(main())
