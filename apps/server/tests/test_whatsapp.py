"""WhatsApp beyond the recorded conversations: who may post, linking a number by QR, and who answers."""

import json

import pytest

from app.agents.whatsapp.agent import prices_in
from app.agents.whatsapp.service import QR_TTL_MS
from app.auth.guard import Rate
from app.clock import iso
from app.signing import sign_event
from app.usage import cycle_for, previous_cycle

from .conftest import PULSE
from .test_base import sign_in

SECRET = "whatsapp-test-secret-0123456789"
NUMBER = "19025550101"
HARBOUR = "00000062-0000-4000-8000-000000000002"
NOW = 1_797_519_600_000
OWNER, STAFF = "both@harbour.test", "a@harbour.test"


@pytest.fixture(scope="module", autouse=True)
async def number(db):
    await db.query("insert into channels (business_id, kind, phone_number, monthly_limit) values ($1, 'whatsapp', $2, 100)",
                   [HARBOUR, NUMBER])


@pytest.fixture
def clock():
    return {"now": NOW}


@pytest.fixture
def client(client_for, clock):
    return client_for(now=lambda: clock["now"], whatsapp_secret=SECRET)


def event(id, type, **more):
    return {"id": id, "type": type, "channelNumber": NUMBER, "at": iso(NOW), **more}


async def post(client, body, secret=SECRET, now=NOW, **headers):
    raw = json.dumps(body).encode() if isinstance(body, dict) else body
    return await client.post("/api/whatsapp/events", content=raw, headers={"x-pulse-wa-signature": sign_event(secret, raw, now), **headers})


async def test_only_our_gateway_may_post(client, client_for):
    connected = event("e1", "connection", status="connected")
    assert (await client.post("/api/whatsapp/events", json=connected)).status_code == 401
    assert (await post(client, connected, secret="wrong")).status_code == 401
    assert (await post(client, connected, now=NOW - 301_000)).status_code == 401  # an old, captured event
    assert (await post(client_for(), connected)).json()["error"]["code"] == "whatsapp_not_configured"
    assert (await post(client_for(whatsapp_secret=SECRET, now=lambda: NOW, rates={"events": Rate(0, 60)}), connected)).status_code == 429
    assert (await post(client, connected, **{"sec-fetch-site": "cross-site", "origin": "https://gateway.test"})).status_code == 200


async def test_bad_events_and_unknown_numbers(client, db):
    assert (await post(client, b"{")).status_code == 400
    for bad in (event("e2", "party"), event("e2", "message", **{"from": "+1 555", "parts": []}), event("e2", "connection", status="up")):
        res = await post(client, bad)
        assert res.status_code == 422 and res.json()["error"]["fieldErrors"]
    unknown = {**event("e3", "connection", status="connected"), "channelNumber": "15550100399"}
    assert (await post(client, unknown)).status_code == 404
    assert await db.query("select 1 from wa_events where id = 'e3'") == []


async def test_the_owner_links_the_number_by_qr(client, clock, db):
    await db.query("update channels set link_status = null where phone_number = $1", [NUMBER])
    await sign_in(client, db, OWNER)

    async def shown():
        [item] = (await client.get("/api/app/whatsapp")).json()["items"]
        return item

    assert (await shown())["assistant"] == "on" and (await shown())["qr"] is None
    await post(client, event("q1", "qr", qr="2@first-code"))
    await post(client, event("q2", "qr", qr="2@second-code"))
    item = await shown()
    assert item["qr"]["svg"].startswith("<svg") and "viewBox" in item["qr"]["svg"] and item["qr"]["at"] == iso(NOW)
    assert (item["phoneNumber"], item["conversationsUsed"], item["conversationsLimit"], item["newLeads"]) == (NUMBER, 0, 100, 0)
    stored = await db.query("select response::text as t from wa_events union all select details::text from activity_log")
    assert not any("second-code" in r["t"] for r in stored if r["t"])
    clock["now"] += QR_TTL_MS + 1000
    assert (await shown())["qr"] is None  # too old to scan
    await post(client, event("q3", "qr", qr="2@third-code"), now=clock["now"])
    await post(client, event("c1", "connection", status="connected"), now=clock["now"])
    item = await shown()
    assert item["linkStatus"] == "connected" and item["qr"] is None and item["linkSeenAt"] == iso(clock["now"])
    await post(client, event("c2", "connection", status="needs_relink"), now=clock["now"])
    assert await db.query("select level from activity_log where action = 'whatsapp.needs_relink'") == [{"level": "warning"}]


async def test_the_owner_chooses_who_answers(client, client_for, db):
    csrf = await sign_in(client, db, OWNER)

    async def choose(assistant, business=HARBOUR):
        return await client.patch(f"/api/app/whatsapp/{business}", json={"assistant": assistant}, headers={"x-csrf-token": csrf})

    assert (await choose("fallback")).status_code == 204
    [row] = await db.query("select details from activity_log where action = 'channel.state_changed' and details->>'by' = 'owner'")
    assert row["details"] == {"kind": "whatsapp", "from": "on", "to": "fallback", "by": "owner"}
    assert [(await choose("off")).status_code, (await choose("on", PULSE)).status_code] == [422, 404]
    await db.query("update channels set state = 'off' where phone_number = $1", [NUMBER])
    res = await choose("on")
    assert res.status_code == 409 and res.json()["error"]["message"].startswith("Deskavo has turned WhatsApp off")
    staff = client_for()
    await sign_in(staff, db, STAFF)
    assert (await staff.get("/api/app/whatsapp")).status_code == 403


async def test_billing_cycles_and_prices():
    assert cycle_for("2026-12-17", 1) == {"start": "2026-12-01", "end": "2026-12-31"}
    assert cycle_for("2026-01-05", 20) == {"start": "2025-12-20", "end": "2026-01-19"}
    assert cycle_for("2026-01-28", 28) == {"start": "2026-01-28", "end": "2026-02-27"}
    assert previous_cycle("2026-03-10", 28) == {"start": "2026-01-28", "end": "2026-02-27"}
    assert prices_in("from $ 180.00, 1,200 dollars or 75 €") == ["180", "1200", "75"]
