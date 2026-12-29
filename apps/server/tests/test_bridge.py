"""The live voice bridge, with stand-in sockets."""

import asyncio
import base64
import json
from types import SimpleNamespace

import pytest

from app.agents.phone.bridge import MISSED, STILL_THERE, Bridge
from app.background import settle

from .fakes import FakeAgent, until

SETTINGS = {"type": "Settings", "agent": {"greeting": "Hello"}}
MARK = {"event": "mark", "mark": {"name": "deskavo-after"}}


class FakePhone:
    def __init__(self):
        self.heard, self.closed, self._inbox = [], False, asyncio.Queue()

    async def receive(self):
        return await self._inbox.get()

    async def send_text(self, text):
        self.heard.append(json.loads(text))

    def hang_up(self):
        self._inbox.put_nowait({"type": "websocket.disconnect", "code": 1006})

    async def close(self):
        self.closed = True
        self.hang_up()

    def sends(self, *messages):
        for m in messages:
            self._inbox.put_nowait({"type": "websocket.receive", "text": json.dumps(m)})


class Hooks:
    def __init__(self, **answers):
        self.answers, self.seen = answers, []

    def __getattr__(self, name):
        async def hook(*args):
            self.seen.append((name, *args))
            answer = self.answers.get(name)
            if isinstance(answer, Exception):
                raise answer
            return await answer() if callable(answer) else answer
        return hook

    def of(self, name):
        return [s[1:] for s in self.seen if s[0] == name]


def media(*data):
    return {"event": "media", "media": {"payload": base64.b64encode(bytes(data)).decode()}}


@pytest.fixture
async def call():
    lines = []

    async def make(ready=True, timing=None, agent=None, begin=True, **answers):
        phone, agent = FakePhone(), agent or FakeAgent()
        hooks = Hooks(**{"start": (SETTINGS, {"call": "CA1"}), "function_call": {"content": "saved"}, **answers})

        async def open_agent():
            if isinstance(agent, Exception):
                raise agent
            return agent

        timing = {"hangup_timeout": 0.05, "filler_after": 0.02, **(timing or {})}
        bridge = Bridge(phone, open_agent, hooks, {"token": "u", "x": "1"}, **timing)
        task = asyncio.create_task(bridge.run())
        lines.append((phone, task))
        if begin:
            phone.sends({"event": "start", "start": {"streamSid": "MZ1", "callSid": "CA1", "customParameters": {"token": "t"}}})
            await until(lambda: hooks.of("start"))
        if ready:
            agent.says({"type": "SettingsApplied"})
            await until(lambda: bridge.ready)
        return SimpleNamespace(phone=phone, agent=agent, hooks=hooks, bridge=bridge)

    yield make
    for phone, task in lines:
        phone.hang_up()
        await task
    await settle()


async def test_settings_after_welcome_and_audio_once_they_are_applied(call):
    c = await call(ready=False)
    assert c.hooks.of("start") == [("CA1", {"token": "t", "x": "1"}, [])]
    c.phone.sends(media(1, 2))
    await until(lambda: c.bridge.queued)
    assert c.agent.sent == []
    c.agent.says({"type": "Welcome"}, {"type": "SettingsApplied"})
    await until(lambda: c.bridge.ready)
    c.phone.sends(media(3))
    await until(lambda: len(c.agent.sent) == 3)
    assert c.agent.sent == [SETTINGS, b"\x01\x02", b"\x03"]


async def test_a_hello_does_not_cut_the_greeting_off(call):
    c = await call(timing={"whole_greeting": True})
    c.agent.says(b"\x09" * 800, {"type": "UserStartedSpeaking"})  # a tenth of a second of greeting
    c.phone.sends(media(1, 2))
    await until(lambda: c.agent.sent[-1:] == [b"\xff\xff"])  # the agent hears silence
    assert [m["event"] for m in c.phone.heard] == ["media"]
    await until(lambda: not c.bridge._in_greeting())
    c.agent.says(b"\x09" * 800, {"type": "UserStartedSpeaking"})
    c.phone.sends(media(3))
    await until(lambda: c.agent.sent[-1:] == [b"\x03"] and c.phone.heard[-1]["event"] == "clear")
    assert c.bridge.interrupted == 1


async def test_audio_to_the_caller_and_clearing_it_when_they_talk(call):
    c = await call()
    c.agent.says(b"\x09\x08", {"type": "UserStartedSpeaking"})
    await until(lambda: len(c.phone.heard) == 2)
    assert c.phone.heard == [{**media(9, 8), "streamSid": "MZ1"}, {"event": "clear", "streamSid": "MZ1"}]


async def test_function_calls(call):
    c = await call()
    c.agent.calls("server_fn", id="f0", client_side=False)
    c.agent.calls("book_demo", '{"name":"Sara"}')
    await until(c.agent.answers)
    assert c.hooks.of("function_call") == [("book_demo", {"name": "Sara"}, {"call": "CA1"})]
    assert c.agent.answers() == [{"type": "FunctionCallResponse", "id": "f1", "name": "book_demo", "content": "saved"}]


async def test_a_cancelled_call_is_not_answered_and_a_failed_one_is(call):
    released = asyncio.Event()

    async def slow():
        await released.wait()
        return {"content": "late"}

    c = await call(function_call=slow)
    c.agent.calls("take_message", id="f3")
    c.agent.says({"type": "FunctionCallCancelled", "functions": [{"id": "f3"}]})
    await until(lambda: c.bridge.cancelled)
    released.set()
    c.hooks.answers["function_call"] = RuntimeError("db down")
    c.agent.calls("book_demo", "not json", id="f4")
    await until(c.agent.answers)
    [answer] = c.agent.answers()
    assert answer["id"] == "f4" and "take a message" in answer["content"]


async def test_hangs_up_after_the_goodbye_has_played(call):
    c = await call(function_call={"content": "ok", "after": "hangup"}, timing={"hangup_timeout": 5})
    c.agent.says({"type": "ConversationText", "role": "user", "content": "Bye"})
    goodbye = 'Goodbye from \\{"word": "Deskavo", "pronounce": "dˈɛsk"\\}!'
    c.agent.says({"type": "ConversationText", "role": "assistant", "content": goodbye})
    c.agent.calls("end_call")
    await until(c.agent.answers)
    await until(lambda: c.bridge.after)
    c.agent.says({"type": "AgentAudioDone"})
    await until(lambda: c.phone.heard)
    assert c.phone.heard == [{**MARK, "streamSid": "MZ1"}] and not c.hooks.of("hangup")
    c.phone.sends(MARK, {"event": "stop"})
    await until(lambda: c.hooks.of("ended"))
    assert c.hooks.of("hangup") == [({"call": "CA1"},)]
    transcript = [{"role": "caller", "text": "Bye"}, {"role": "agent", "text": "Goodbye from Deskavo!"}]
    assert c.hooks.of("ended") == [({"call": "CA1"}, transcript, "agent_hung_up")]
    assert c.agent.closed


async def test_transfers_even_when_the_stream_ends_first(call):
    line = {}

    async def transfer():
        line["phone"].sends({"event": "stop"})  # the phone company takes the call off the stream before it answers us
        await asyncio.sleep(0.05)

    c = await call(function_call={"content": "ok", "after": "transfer"}, transfer=transfer)
    line["phone"] = c.phone
    c.agent.calls("transfer_to_human")
    await until(lambda: c.bridge.after)
    c.agent.says({"type": "AgentAudioDone"})
    c.phone.sends(MARK)
    await until(lambda: c.hooks.of("ended"))
    await settle()
    assert [e[2] for e in c.hooks.of("ended")] == ["transferred"] and not c.hooks.of("hangup")


async def test_a_transfer_that_does_not_work_never_leaves_silence(call):
    c = await call(function_call={"content": "ok", "after": "transfer"}, transfer=RuntimeError("down"))
    c.agent.calls("transfer_to_human")
    await until(lambda: c.hooks.of("ended"))
    assert c.phone.closed and c.hooks.of("ended")[0][2] == "transfer_failed"


async def test_hangs_up_anyway_when_the_goodbye_never_finishes(call):
    c = await call(function_call={"content": "ok", "after": "hangup"})
    c.agent.calls("end_call")
    await until(lambda: c.hooks.of("hangup"))


async def test_an_error_or_a_drop_runs_the_fallback_once(call):
    c = await call()
    c.agent.says({"type": "Error", "code": "FAILED_TO_THINK", "description": "x"})
    await until(lambda: c.hooks.of("ended"))
    await settle()
    assert len(c.hooks.of("failed")) == 1 and c.hooks.of("ended")[0][2] == "agent_error:FAILED_TO_THINK"
    second = await call()
    await second.agent.close()
    await until(lambda: second.hooks.of("ended"))
    assert len(second.hooks.of("failed")) == 1 and second.hooks.of("ended")[0][2] == "agent_closed"
    third = await call(ready=False, agent=OSError("no network"), failed=RuntimeError("no phone"))
    await until(lambda: third.hooks.of("ended"))
    assert third.hooks.of("ended")[0][2] == "agent_unreachable" and third.phone.closed


async def test_refuses_a_stream_the_server_does_not_accept(call):
    for start in (None, RuntimeError("db down")):
        c = await call(ready=False, start=start)
        await until(lambda c=c: c.phone.closed)
        assert c.bridge.agent is None and not c.hooks.of("ended")


async def test_the_time_limit(call):
    c = await call(timing={"max_seconds": 0.1, "hangup_timeout": 0.05})
    await until(lambda: c.hooks.of("ended"))
    said = [m["message"] for m in c.agent.sent]
    assert "nearly out of time" in said[0] and "goodbye" in said[1] and len(said) == 2
    assert c.hooks.of("hangup") and c.hooks.of("ended")[0][2] == "time_limit"


async def test_says_something_when_the_answer_is_slow(call):
    c = await call(function_call={"content": "ok", "after": "hangup"}, timing={"hangup_timeout": 5})
    asks = {"type": "ConversationText", "role": "user", "content": "What do you do?"}
    c.agent.says(asks)
    await until(lambda: c.agent.sent)
    assert c.agent.sent == [{"type": "InjectAgentMessage", "message": "One moment, please.", "behavior": "queue"}]
    c.agent.says(asks, b"\x01")  # answered at once
    await until(lambda: c.phone.heard)
    c.agent.says(asks, {"type": "UserStartedSpeaking"})  # the caller goes on
    await asyncio.sleep(0.05)
    assert len(c.agent.sent) == 1
    # The end of a filler is not the end of the goodbye.
    c.agent.calls("end_call")
    await until(lambda: c.bridge.after)
    c.agent.says({"type": "AgentAudioDone"})
    await until(lambda: not c.bridge.filler_playing)
    assert [h["event"] for h in c.phone.heard] == ["media", "clear"]
    c.agent.says({"type": "AgentAudioDone"})
    await until(lambda: c.phone.heard[-1]["event"] == "mark")


async def test_the_line_is_never_left_silent(call):
    """A real call was silent for 16 seconds: the agent's answer was cut off by a sound, and nobody spoke again."""
    c = await call(timing={"quiet_after": 0.05, "filler_after": 5})
    said = lambda: [m["message"] for m in c.agent.sent if m["type"] == "InjectAgentMessage"]  # noqa: E731
    c.agent.says({"type": "ConversationText", "role": "user", "content": "Tobey."}, b"\x01", {"type": "UserStartedSpeaking"})
    await until(lambda: said() == [MISSED])
    c.agent.says({"type": "InjectionRefused"})  # they are still talking: it waits again
    await until(lambda: said() == [MISSED] * 2)
    c.agent.says(b"\x01")
    await until(lambda: said() == [MISSED, MISSED, STILL_THERE])
    c.agent.says(b"\x01")
    await asyncio.sleep(0.2)
    assert len(said()) == 3  # it does not go on for ever
    c.agent.says({"type": "ConversationText", "role": "user", "content": "I am here."}, b"\x01")
    await until(lambda: len(said()) == 4)


async def test_a_dead_connection_brings_a_fresh_agent(call):
    c = await call(timing={"quiet_after": 0.05, "filler_after": 5})
    c.agent.says({"type": "ConversationText", "role": "user", "content": "Tobey."})
    await until(lambda: c.hooks.of("failed"))  # it was asked to speak up, and nothing came back
    assert [m["message"] for m in c.agent.sent if m["type"] == "InjectAgentMessage"] == [MISSED]


async def test_a_short_answer_that_was_not_heard_is_asked_again(call):
    c = await call(timing={"quiet_after": 0.05, "filler_after": 5})
    c.agent.says(b"\x01")  # "May I have your name?"
    await until(lambda: c.phone.heard)
    await asyncio.sleep(0.03)  # more than one step of the Windows clock (0.016 s)
    c.phone.sends(media(*[0x10] * 160))  # "Tobey", and Deepgram sends nothing
    await until(lambda: any(not isinstance(m, bytes) and m.get("message") == MISSED for m in c.agent.sent))


async def test_a_caller_who_talks_is_not_spoken_over(call):
    c = await call(timing={"quiet_after": 0.1, "filler_after": 5})
    c.agent.says({"type": "UserStartedSpeaking"})
    for _ in range(15):  # a long sentence: Deepgram sends nothing until it ends
        c.phone.sends(media(*[0x10] * 160))
        await asyncio.sleep(0.02)
    assert not [m for m in c.agent.sent if not isinstance(m, bytes)]
    c.phone.sends(media(*[0xFF] * 160))
    await until(lambda: any(m.get("message") == MISSED for m in c.agent.sent if not isinstance(m, bytes)))


async def test_a_word_that_was_not_heard_is_asked_for_soon(call):
    """A real call: the caller said their name, no words came of it, and the line was silent until they said "Hello?"."""
    c = await call(timing={"quiet_after": 1, "filler_after": 5})
    now = asyncio.get_running_loop().time

    def said():
        return [m["message"] for m in c.agent.sent if not isinstance(m, bytes) and m["type"] == "InjectAgentMessage"]

    c.agent.says(b"\x10" * 80)  # "What's your name?"
    await asyncio.sleep(0.5)
    c.phone.sends(media(*[0x10] * 800))  # a click: not a word
    await asyncio.sleep(0.05)
    assert not c.bridge.lost
    c.phone.sends(media(*[0x10] * 1600))
    await until(lambda: c.bridge.lost)
    spoke = now()
    await until(lambda: said() == [MISSED])
    assert 0.5 < now() - spoke < 0.9  # not the 1.6 of a caller who is thinking


async def test_an_agent_cut_off_by_nothing_goes_on_soon(call):
    c = await call(timing={"quiet_after": 1, "filler_after": 5})
    c.agent.says(b"\x10" * 80, {"type": "UserStartedSpeaking"})
    await until(lambda: c.bridge.lost)
    c.agent.says({"type": "ConversationText", "role": "user", "content": "Store visits."})
    await until(lambda: not c.bridge.lost)  # the words came: the answer gets its usual time


async def test_a_broken_line_is_not_a_hang_up(call):
    c = await call()
    c.phone.hang_up()
    await until(lambda: c.hooks.of("ended"))
    assert c.hooks.of("ended")[0][2] == "connection_lost"
    other = await call()
    other.phone.sends({"event": "stop"})
    await until(lambda: other.hooks.of("ended"))
    assert other.hooks.of("ended")[0][2] == "caller_hung_up"


async def test_keypad_zero_asks_for_a_person(call):
    c = await call(ready=False)
    c.phone.sends({"event": "dtmf", "dtmf": {"digit": "0"}}, media(1))
    await until(lambda: c.bridge.queued)
    c.agent.says({"type": "SettingsApplied"})
    c.phone.sends({"event": "dtmf", "dtmf": {"digit": "5"}}, {"event": "dtmf", "dtmf": {"digit": "0"}})
    await until(lambda: len(c.agent.sent) >= 2)
    await asyncio.sleep(0.02)
    assert [m if isinstance(m, bytes) else m["type"] for m in c.agent.sent] == [b"\x01", "InjectUserMessage"]


async def test_keeps_the_agent_awake(call):
    c = await call(timing={"keep_alive": 0.01})
    await until(lambda: len(c.agent.sent) > 2)
    assert {m["type"] for m in c.agent.sent} == {"KeepAlive"}
