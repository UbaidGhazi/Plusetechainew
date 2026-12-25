"""python voice_check.py --env-file ../../.env [calls]: one spoken call after another with the real phone agent.

A made-up caller (a Deepgram voice) talks to the agent through the same bridge as a phone call. It prints what was said and
how long each answer took, and exits 1 when an answer is missing. No phone number and no database: nothing is saved. A call
takes about two minutes and is billed by Deepgram like a real one.
"""

import asyncio
import base64
import json
import os
import sys
import time

import httpx

from app.__main__ import read_env_file, run, set_up_logs
from app.agents.phone.bridge import Bridge, open_deepgram
from app.agents.phone.receptionist import DEFAULT_VOICE, agent_name, greeting_for, receptionist_prompt, receptionist_settings
from app.clock import now_ms

HOURS = {day: {"open": "09:00", "close": "17:00"} for day in ("mon", "tue", "wed", "thu", "fri")}
LINES = ["Hi, what does Deskavo do?", "I run a dental clinic, and we miss a lot of calls in the evening.",
         "Mostly by phone. How much does it cost?", "Can somebody from your team call me back?", "My name is Sam Carter.",
         "No, that's all. Thank you, goodbye."]
QUIET = b"\xff" * 160  # 20 ms of silence
BYTES_PER_SECOND = 8000
SLOW = 6  # seconds


class Caller:
    """The phone company's side of the call: plays the caller's lines and hears the agent."""

    def __init__(self):
        self.inbox, self.speech = asyncio.Queue(), bytearray()
        self.first = self.heard_until = self.last = None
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
            self.first, self.last = self.first or now, now
            self.heard_until = max(now, self.heard_until or 0) + len(base64.b64decode(message["media"]["payload"])) / BYTES_PER_SECOND
        elif message["event"] == "clear":
            self.heard_until = now
        elif message["event"] == "mark":
            asyncio.get_running_loop().call_later(max(0, (self.heard_until or now) - now), lambda: self.says(**message))

    async def microphone(self):
        at = time.monotonic()
        while not self.over:
            sound = bytes(self.speech[:160])
            del self.speech[:160]
            self.says(event="media", media={"payload": base64.b64encode(sound + QUIET[len(sound):]).decode()})
            at += 0.02
            await asyncio.sleep(max(0, at - time.monotonic()))

    async def answer(self, since):
        """Seconds until the agent began to answer, once it has finished; None when it said nothing for 20 seconds."""
        while not self.over:
            now = time.monotonic()
            if self.first and now > self.heard_until + 1.5 and now > self.last + 2.5:
                break
            if not self.first and now > since + 20:
                break
            await asyncio.sleep(0.05)
        began, self.first = self.first, None
        return began and round(began - since, 1)


class Hooks:
    def __init__(self, caller):
        self.caller, self.transcript = caller, []

    async def start(self, call, parameters, transcript):
        self.transcript = transcript
        prompt = receptionist_prompt("", HOURS, "America/Toronto", now_ms(), agent_name(DEFAULT_VOICE))
        return receptionist_settings(prompt, greeting_for(None, agent_name(DEFAULT_VOICE))), {"call": call}

    async def function_call(self, name, args, context):
        if name == "end_call":
            return {"content": "Say goodbye.", "after": "hangup"}
        return {"content": "Not available in this check. Offer to take their name and what it is about."}

    async def hangup(self, context):
        await self.caller.close()

    async def failed(self, context):
        await self.caller.close()

    async def ended(self, context, transcript, reason):
        print(f"  ended: {reason}")


async def one_call(speech, key):
    caller = Caller()
    hooks = Hooks(caller)
    bridge = asyncio.create_task(Bridge(caller, lambda: open_deepgram(key), hooks).run())
    began, delays = time.monotonic(), []
    caller.says(event="start", start={"callSid": "check"})
    microphone = asyncio.create_task(caller.microphone())
    delays.append(await caller.answer(began))
    for sound in speech:
        if caller.over:
            break
        caller.speech.extend(sound)
        delays.append(await caller.answer(time.monotonic() + len(sound) / BYTES_PER_SECOND))
    if not caller.over:
        caller.says(event="stop")
        await asyncio.sleep(0.5)
        await caller.close()
    await asyncio.gather(bridge, microphone)
    for turn in hooks.transcript:
        print(f"  {turn['role']}: {turn['text']}")
    print(f"  seconds until each answer: {delays}")
    goodbye = delays.pop() if len(delays) == len(LINES) + 1 else 0  # the agent may leave the last word to the caller
    return all(d is not None and d < SLOW for d in delays) and len(delays) == len(LINES) and (goodbye or 0) < SLOW


async def main():
    set_up_logs()
    if "--env-file" in sys.argv:
        read_env_file(sys.argv[sys.argv.index("--env-file") + 1])
    key = os.environ["DEEPGRAM_API_KEY"]
    calls = int(sys.argv[-1]) if sys.argv[-1].isdigit() else 1
    async with httpx.AsyncClient(timeout=30) as http:
        speech = []
        for line in LINES:
            r = await http.post("https://api.deepgram.com/v1/speak?model=aura-2-orion-en&encoding=mulaw&sample_rate=8000&container=none",
                                headers={"Authorization": f"Token {key}"}, json={"text": line})
            speech.append(r.raise_for_status().content)
    good = 0
    for n in range(calls):
        print(f"call {n + 1}")
        good += await one_call(speech, key)
    print(f"{good} of {calls} calls went well")
    sys.exit(good < calls)


if __name__ == "__main__":
    run(main())
