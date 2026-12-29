"""The phone endpoints and whole calls through the stream, with Telnyx and Twilio. A real server on this machine, with
stand-ins for the phone companies' APIs and Deepgram; the key pair is made here. Numbers are fictional 555-01xx ones."""

import asyncio
import base64
import json
import re
from types import SimpleNamespace
from urllib.parse import parse_qs, urlencode

import httpx
import pytest
import uvicorn
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from websockets.asyncio.client import connect

from app.agents.phone import phones
from app.agents.phone.call import PhoneAgent, Receptionist
from app.agents.phone.receptionist import VOICE_KEYS
from app.agents.site.knowledge import Knowledge
from app.background import settle
from app.clock import iso

from .conftest import PULSE
from .fakes import FakeAgent, until
from .test_base import sign_in

NOW = 1_797_883_200_000  # Monday 21 December 2026, 3 pm in Toronto
SECRET = "phone-test-secret-0123456789abcdef"
PUBLIC = "https://voice.example.test"
KEY = Ed25519PrivateKey.generate()
PUBLIC_KEY = base64.b64encode(KEY.public_key().public_bytes_raw()).decode()
HARBOUR = "00000062-0000-4000-8000-000000000002"


def signed(timestamp, body):
    return base64.b64encode(KEY.sign(f"{timestamp}|{body}".encode())).decode()


@pytest.fixture
def outside():
    """What left the server, and Deepgram's sockets."""
    out = SimpleNamespace(agents=[], updates=[], samples=0)

    def answer(request):
        if request.url.host == "api.deepgram.com":
            out.samples += 1
            return httpx.Response(200, content=b"ID3")
        body = parse_qs(request.content.decode())
        xml = (body.get("Texml") or body.get("Twiml"))[0]
        out.updates.append(SimpleNamespace(url=str(request.url), auth=request.headers["authorization"], xml=xml))
        return httpx.Response(200, json={})

    async def open_agent():
        out.agents.append(FakeAgent())
        return out.agents[-1]

    out.http, out.open_agent = httpx.AsyncClient(transport=httpx.MockTransport(answer)), open_agent
    return out


@pytest.fixture
def server(client_for, outside):
    def make(phone="telnyx", **more):
        number = "+15550100199"
        phone = (phones.Telnyx(outside.http, "telnyx-test-key", PUBLIC_KEY, number) if phone == "telnyx"
                 else phones.Twilio(outside.http, "AC-test", "twilio-token", None) if phone else None)
        agent = PhoneAgent(SECRET, "unused", outside.http, phone, PUBLIC, staff_number="+15550100100", blocked_numbers=("+15550100666",),
                           open_agent=outside.open_agent, **more)
        return client_for(now=lambda: NOW, business_id=PULSE, phone_agent=agent)

    return make


async def telnyx(client, url, sign=True, **params):
    body, t = urlencode(params), str(NOW // 1000)
    headers = {"content-type": "application/x-www-form-urlencoded"}
    if sign:
        headers |= {"telnyx-timestamp": t, "telnyx-signature-ed25519": signed(t, body)}
    return await client.post(url, content=body, headers=headers)


async def twilio(client, url, auth="twilio-token", **params):
    return await client.post(url, data=params, headers={"x-twilio-signature": phones.twilio_signature(auth, PUBLIC + url, params)})


def incoming(client, call_sid, caller="+15550100123"):
    return telnyx(client, "/api/voice/telnyx/incoming", AccountSid="acc-1", CallSid=call_sid, From=caller, To="+15550100199")


def found(pattern, text):
    return re.search(pattern, text)[1].replace("&amp;", "&").replace(PUBLIC, "")


def token_in(xml):
    return phones.verify_call_token(SECRET, found(r'name="token" value="([^"]+)"', xml), NOW)


def test_signatures():
    phone = phones.Telnyx(None, "k", PUBLIC_KEY)
    t = str(NOW // 1000)
    good = {"telnyx-timestamp": t, "telnyx-signature-ed25519": signed(t, "a=1")}

    def ok(headers=good, body=b"a=1", now=NOW):
        return phone.valid_request("", headers, body, {}, now)

    assert ok()
    assert not ok(body=b"a=2") and not ok(now=NOW + 6 * 60_000)
    assert not ok({**good, "telnyx-signature-ed25519": "bm90IGEgc2lnbmF0dXJl"}) and not ok({"telnyx-timestamp": t}) and not ok({})
    for wrong in ("KEY0123", None):
        with pytest.raises(ValueError, match="TELNYX_PUBLIC_KEY"):
            phones.Telnyx(None, "k", wrong)
    # Twilio's own worked example.
    params = {"Digits": "1234", "To": "+18005551212", "From": "+14158675310", "Caller": "+14158675310", "CallSid": "CA1234567890ABCDE"}
    assert phones.twilio_signature("12345", "https://example.com/myapp.php?foo=1&bar=2", params) == "L/OH5YylLD5NRKLltdqwSvS0BnU="


def test_call_tokens():
    token = phones.sign_call_token(SECRET, {"c": "CA1"}, 1000)
    assert phones.verify_call_token(SECRET, token, 2000)["c"] == "CA1"
    for secret, t, now in ((SECRET, token, 200_000), ("other", token, 2000), (SECRET, token + "x", 2000), (SECRET, "é.é", 2000),
                           (SECRET, None, 2000), (SECRET, "", 2000)):
        assert phones.verify_call_token(secret, t, now) is None


async def test_answers_signed_calls_only(server, client_for):
    client = server()
    assert (await telnyx(client, "/api/voice/telnyx/incoming", sign=False, AccountSid="a", CallSid="v3:x")).status_code == 403
    assert (await telnyx(client, "/api/voice/telnyx/incoming", CallSid="v3:x")).status_code == 400  # no account to act under
    assert (await telnyx(client, "/api/voice/twilio/incoming", CallSid="CA1")).status_code == 503
    assert (await telnyx(client, "/api/voice/other/incoming", CallSid="CA1")).status_code == 404
    assert (await incoming(client_for(business_id=PULSE), "v3:x")).status_code == 503
    assert (await incoming(server(phone=None), "v3:x")).status_code == 503
    res = await incoming(client, "v3:answer")
    assert res.status_code == 200 and res.headers["content-type"].startswith("text/xml")
    assert '<Connect><Stream url="wss://voice.example.test/api/voice/stream?token=' in res.text
    assert {"c": "v3:answer", "f": "+15550100123", "a": "acc-1"}.items() <= token_in(res.text).items()


async def test_twilio_works_the_same(server):
    client = server("twilio")
    call = {"CallSid": "CA-1", "From": "+15550100124", "To": "+15550100999"}
    assert (await twilio(client, "/api/voice/twilio/incoming", auth="wrong", **call)).status_code == 403
    res = await twilio(client, "/api/voice/twilio/incoming", **call)
    assert '<Stream url="wss://voice.example.test/api/voice/stream">' in res.text
    payload = token_in(res.text)
    assert (payload["c"], payload["f"], "a" in payload) == ("CA-1", "+15550100124", False)
    # The stream of another call may not use this call's token.
    hooks, token = client.app.state.receptionist, found(r'name="token" value="([^"]+)"', res.text)
    assert await hooks.start("CA-other", {"token": token}, []) is None
    assert await hooks.start("CA-1", {"token": token}, [])


async def test_blocked_and_too_many_calls(server, db):
    client = server()
    assert "cannot take more calls" in (await incoming(client, "v3:b", "+1 (555) 010-0666")).text
    for i in range(5):
        await db.query(
            """insert into receptionist_calls (business_id, call_sid, caller_phone, started_at, ended_at, duration_seconds, outcome,
                                               end_reason)
               values ($1, $2, '+15550100555', $3, $3, 30, 'no_details', 'caller_hung_up')""", [PULSE, f"CA-spam-{i}", iso(NOW - 600_000)])
    assert "cannot take more calls" in (await incoming(client, "v3:s", "+15550100555")).text
    assert "<Stream" in (await incoming(client, "v3:o", "+15550100556")).text


@pytest.fixture
async def line(server, outside):
    """line(call_sid) -> a caller talking to the agent through a real web socket."""
    client = server()
    web = uvicorn.Server(uvicorn.Config(client.app, port=0, log_level="warning", lifespan="off"))
    web.install_signal_handlers = lambda: None
    task = asyncio.create_task(web.serve())
    await until(lambda: web.started or task.done())
    base = f"ws://127.0.0.1:{web.servers[0].sockets[0].getsockname()[1]}/api/voice/stream"
    phones_open = []

    async def dial(query):
        phone, heard = await connect(base + query), []
        phones_open.append(phone)

        async def listen():
            async for m in phone:
                heard.append(json.loads(m))

        listening = asyncio.create_task(listen())
        # Telnyx's own start message: no streamSid, and another id for the call.
        await phone.send(json.dumps({"event": "start", "stream_id": "s1", "start": {"call_control_id": "v3:other"}}))
        return SimpleNamespace(phone=phone, heard=heard, closed=listening)

    async def talk(xml):
        before = len(outside.agents)
        call = await dial("?" + found(r'<Stream url="[^"?]+\?([^"]+)"', xml))
        await until(lambda: len(outside.agents) > before)
        call.agent = outside.agents[-1]
        call.agent.says({"type": "Welcome"}, {"type": "SettingsApplied"})
        await until(lambda: call.agent.sent)
        call.xml = xml
        return call

    async def hears_goodbye(call, count):
        """The agent's last words have played."""
        await until(lambda: call.agent.answers())
        call.agent.says({"type": "AgentAudioDone"})
        await until(lambda: call.heard and call.heard[-1]["event"] == "mark")
        await call.phone.send(json.dumps(call.heard[-1]))
        await until(lambda: len(outside.updates) == count)

    async def begin(call_sid):
        return await talk((await incoming(client, call_sid)).text)

    yield SimpleNamespace(client=client, dial=dial, talk=talk, begin=begin, hears_goodbye=hears_goodbye)
    for phone in phones_open:
        await phone.close()
    await settle()
    web.should_exit = True
    await task


async def test_a_whole_call(line, outside, db):
    call = await line.begin("v3:whole-call")
    settings = call.agent.sent[0]
    assert settings["type"] == "Settings" and "Deskavo" in settings["agent"]["greeting"]
    await call.phone.send(json.dumps({"event": "media", "media": {"payload": base64.b64encode(b"\x07\x08").decode()}}))
    await until(lambda: b"\x07\x08" in call.agent.sent)
    call.agent.says(b"\x01\x02", {"type": "UserStartedSpeaking"}, {"type": "ConversationText", "role": "user", "content": "secret words"})
    await until(lambda: len(call.heard) == 2)
    assert call.heard == [{"event": "media", "media": {"payload": base64.b64encode(b"\x01\x02").decode()}}, {"event": "clear"}]
    call.agent.calls("end_call")
    await line.hears_goodbye(call, 1)
    [update] = outside.updates
    assert update.url == "https://api.telnyx.com/v2/texml/Accounts/acc-1/Calls/v3%3Awhole-call"
    assert update.auth == "Bearer telnyx-test-key" and "<Hangup/>" in update.xml
    await settle()
    [row] = await db.query("select * from receptionist_calls where call_sid = 'v3:whole-call'")
    assert (row["outcome"], row["end_reason"], row["caller_phone"]) == ("no_details", "agent_hung_up", "+15550100123")
    assert "secret words" not in str(row)


async def test_a_stream_token_works_once(line, outside):
    xml = (await incoming(line.client, "v3:once")).text
    await line.talk(xml)
    transfer = phones.sign_call_token(SECRET, {"c": "v3:once", "f": "+15550100123"}, NOW)
    for query in ("?" + found(r'<Stream url="[^"?]+\?([^"]+)"', xml), f"?token={transfer}", "?token=forged", ""):
        async with asyncio.timeout(5):
            await (await line.dial(query)).closed
    assert len(outside.agents) == 1


async def test_a_dropped_caller_comes_back_once(line, outside):
    first = await line.begin("v3:drop")
    first.agent.says({"type": "ConversationText", "role": "user", "content": "My name is Sande"})
    dropped = found(r'<Redirect method="POST">([^<]+)<', first.xml)
    await asyncio.sleep(0.05)
    first.phone.transport.abort()
    assert (await telnyx(line.client, dropped, AccountSid="acc-1", CallSid="v3:another")).status_code == 403
    again = (await telnyx(line.client, dropped, AccountSid="acc-1", CallSid="v3:drop")).text
    assert "<Redirect" not in again and "having trouble" in again  # a second drop gets the apology
    call = await line.talk(again)
    told = call.agent.sent[0]["agent"]
    assert "cut off" in told["greeting"] and "Caller: My name is Sande" in told["think"][0]["prompt"]
    assert told["speak"] == first.agent.sent[0]["agent"]["speak"]  # the same voice, so the same name
    call.agent.says({"type": "Error", "code": "FAILED_TO_THINK"})  # fails again: no third try
    await until(lambda: outside.updates)
    assert "having trouble" in outside.updates[0].xml and "<Stream" not in outside.updates[0].xml


async def test_an_agent_that_fails_is_replaced(line, outside):
    call = await line.begin("v3:think")
    call.agent.says({"type": "Error", "code": "FAILED_TO_THINK"})
    await until(lambda: outside.updates)
    assert {"c": "v3:think", "r": "dropped", "a": "acc-1"}.items() <= token_in(outside.updates[0].xml).items()


async def test_a_transfer(line, outside, db):
    call = await line.begin("v3:transfer")
    call.agent.calls("transfer_to_human", '{"reason":"pricing"}')
    await line.hears_goodbye(call, 1)
    xml, client = outside.updates[0].xml, line.client
    assert 'callerId="+15550100199"' in xml and ">+15550100100</Number>" in xml
    briefing_url, result = found(r'<Number url="([^"]+)"', xml), found(r'action="([^"]+)"', xml)
    assert (await telnyx(client, briefing_url, sign=False, CallSid="v3:child")).status_code == 403
    assert (await telnyx(client, "/api/voice/telnyx/briefing?token=x", CallSid="v3:child")).status_code == 403
    briefing = (await telnyx(client, briefing_url, CallSid="v3:child")).text
    assert "The caller wants: pricing. Press 1 to take the call." in briefing
    accept = found(r'action="([^"]+)"', briefing)

    async def over(status, call_sid="v3:transfer"):
        return await telnyx(client, result, AccountSid="acc-1", CallSid=call_sid, DialCallStatus=status)

    assert {"c": "v3:transfer", "r": "no_answer", "a": "acc-1"}.items() <= token_in((await over("no-answer")).text).items()
    assert "<Stream" in (await over("completed")).text  # a voicemail picked up: nobody pressed 1
    assert (await over("no-answer", "v3:other")).status_code == 403
    assert (await telnyx(client, accept, CallSid="v3:child", Digits="5")).text == phones.HANG_UP
    assert (await telnyx(client, accept, CallSid="v3:child", Digits="1")).text == phones.CONNECT
    assert (await over("completed")).text == phones.HANG_UP
    # The Activity page shows what became of each transfer, without a phone number.
    await settle()
    noted = await db.query("select action, details from activity_log where action like 'call.transfer%' order by created_at, id")
    assert sorted((n["action"], n["details"].get("result")) for n in noted if n["action"] != "call.transfer_answered") == [
        ("call.transfer_unanswered", "completed"), ("call.transfer_unanswered", "no-answer")]
    assert [n["details"] for n in noted if n["action"] == "call.transfer_answered"] == [{}]


async def test_the_admins_test_call(line, outside, db):
    client = line.client
    csrf = await sign_in(client, db, "sales@pulse.test")
    assert (await client.post("/api/admin/voice/test-call", headers={"x-csrf-token": csrf})).status_code == 403
    csrf = await sign_in(client, db, "admin@pulse.test")
    res = (await client.post("/api/admin/voice/test-call", headers={"x-csrf-token": csrf})).json()
    assert res["path"] == "/api/voice/stream"
    call = await line.dial(f"?token={res['token']}")
    await until(lambda: outside.agents)
    call.agent = outside.agents[-1]
    call.agent.says({"type": "Welcome"}, {"type": "SettingsApplied"})
    call.agent.calls("transfer_to_human")
    await until(lambda: call.agent.answers())
    assert "browser test call" in call.agent.answers()[0]["content"]
    await call.phone.send(json.dumps({"event": "stop"}))
    await until(lambda: call.agent.closed)
    await settle()
    assert outside.updates == []


async def test_the_calls_list(server, db):
    client = server()
    await sign_in(client, db, "sales@pulse.test")
    assert (await client.get("/api/admin/voice/calls")).status_code == 403
    await sign_in(client, db, "admin@pulse.test")
    res = await client.get("/api/admin/voice/calls")
    [spam] = [c for c in res.json()["calls"] if c["callSid"] == "CA-spam-0"]
    assert (spam["callerPhone"], spam["durationSeconds"], spam["estimatedCostUsd"]) == ("•••• 0555", 30, 0.083)
    assert spam["startedAt"] == iso(NOW - 600_000) and "5550100555" not in res.text
    assert res.json()["rates"] == {"deepgram": 0.075, "twilio": 0.0085} and res.json()["month"]["calls"] >= 5


async def test_the_voices(server, db, outside):
    client = server()
    csrf = await sign_in(client, db, "admin@pulse.test")
    await db.query("delete from receptionist_settings")

    async def save(**body):
        return await client.put("/api/admin/voice/settings", json=body, headers={"x-csrf-token": csrf})

    first = (await client.get("/api/admin/voice/settings")).json()
    assert (first["mode"], first["voice"], first["rotation"]) == ("turns", "helena", VOICE_KEYS)
    assert [c["key"] for c in first["choices"]] == VOICE_KEYS and "model" not in first["choices"][0]
    assert list((await save(mode="turns", voice="helena", rotation=["athena"])).json()["error"]["fieldErrors"]) == ["rotation"]
    assert list((await save(mode="two", voice="robot")).json()["error"]["fieldErrors"]) == ["mode", "voice"]

    names = {"helena": "Trisha", "andromeda": "Sasha", "thalia": "Angle", "athena": "Rebecca"}

    async def next_voice(business=PULSE, **more):
        r = Receptionist(db, Knowledge(db, None), business, PhoneAgent(SECRET), None, None, lambda: NOW)
        settings, call = await r.start(None, {"token": phones.sign_call_token(SECRET, {"c": "CA-v", "t": 1, **more}, NOW)}, [])
        agent = settings["agent"]
        assert f"I'm {names[call.voice]}, the AI receptionist" in agent["greeting"]
        assert f"You are {names[call.voice]}, the AI receptionist" in agent["think"][0]["prompt"]
        assert agent["speak"]["provider"]["model"] == f"aura-2-{call.voice}-en"
        return call.voice

    assert [await next_voice(HARBOUR) for _ in range(5)] == [*VOICE_KEYS, "helena"]  # nothing saved yet
    saved = await save(mode="turns", voice="helena", rotation=["athena", "helena", "nope", "athena"])
    assert saved.json() == {"mode": "turns", "voice": "helena", "rotation": ["helena", "athena"]}
    # A caller who comes back keeps their voice, and does not use up a turn.
    voices = [await next_voice(), await next_voice(), await next_voice(v="athena"), await next_voice()]
    assert voices == ["helena", "athena", "athena", "helena"]
    await save(mode="one", voice="andromeda", rotation=[])
    assert await next_voice() == "andromeda"
    [log] = await db.query("select details from activity_log where action = 'receptionist.voice_changed' order by id desc limit 1")
    assert log["details"] == {"mode": "one", "voice": "andromeda", "rotation": []}

    assert (await client.get("/api/admin/voice/samples/robot")).status_code == 404
    for _ in range(2):
        sample = await client.get("/api/admin/voice/samples/thalia")
        assert (sample.status_code, sample.headers["content-type"], sample.content) == (200, "audio/mpeg", b"ID3")
    assert outside.samples == 1


async def test_two_calls_at_once_make_one_lead(server, db):
    r = server().app.state.receptionist
    args = {"caller_agreed": True, "name": "Rosa", "business_name": "Diaz Tiles", "use_calling_number": True,
            "preferred_time": "Tuesday 3 pm"}
    calls = [(await r.start(sid, {"token": phones.sign_call_token(SECRET, {"c": sid, "f": "+15550100177"}, NOW)}, []))[1]
             for sid in ("CA-a", "CA-b")]
    said = await asyncio.gather(*(r.function_call("book_demo", args, c) for c in calls))
    assert all(s["content"].startswith("Saved.") for s in said)
    assert len(await db.query("select 1 from leads where contact_phone = '15550100177'")) == 1
