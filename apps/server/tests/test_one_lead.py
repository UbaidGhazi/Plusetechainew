"""A client's customer who writes on WhatsApp or uses the shared phone line goes on the open lead they already have."""

import json

import pytest

from app.clock import iso
from app.signing import sign_event

SECRET = "one-lead-test-secret-0123456789abcdef"
HARBOUR, NUMBER, CUSTOMER = "00000062-0000-4000-8000-000000000002", "15550100300", "15550190188"
NOW = 1_797_521_460_000


@pytest.fixture
async def lead(db_copy):
    [made] = await db_copy.query(
        """insert into leads (business_id, channel, contact_name, contact_phone, request, status, next_action, due_date)
           values ($1, 'web_form', 'Dana Lee', '(555) 019-0188', 'A quote, please.', 'new', 'Reply to inquiry', '2026-12-18')
           returning id""", [HARBOUR])
    return made["id"]


async def left(db, lead):
    """How many leads this number has at the business, the request that stands, and the notes."""
    rows = await db.query("""select id, request from leads where business_id = $1
                                and right(regexp_replace(contact_phone, '\\D', '', 'g'), 10) = '5550190188'""", [HARBOUR])
    notes = await db.query("select body from notes where lead_id = $1", [lead])
    return [r["id"] for r in rows], rows[0]["request"], "\n".join(n["body"] for n in notes)


@pytest.mark.parametrize("profile, given, together", [
    (None, "Dana Lee", True), ("King", "Dana", True), ("King", None, True), (None, "Omar Khan", False)])
async def test_only_a_name_they_gave_keeps_two_people_apart(client_for, db_copy, lead, profile, given, together):
    await db_copy.query("insert into channels (business_id, kind, phone_number) values ($1, 'whatsapp', $2)", [HARBOUR, NUMBER])
    clock = {"now": NOW}
    client = client_for(db=db_copy, whatsapp_secret=SECRET, now=lambda: clock["now"])
    for i, words in enumerate(filter(None, ("Do you have a discount for students?", given and f"I'm {given}", "And can you come on Friday?"))):
        clock["now"] += 60_000
        body = json.dumps({"id": f"name:{i}", "type": "message", "channelNumber": NUMBER, "from": CUSTOMER, "name": profile, "at": iso(clock["now"]),
                           "parts": [{"id": "p0", "kind": "text", "text": words}]}).encode()
        res = await client.post("/api/whatsapp/events", content=body, headers={"x-pulse-wa-signature": sign_event(SECRET, body, clock["now"])})
        assert res.status_code == 200, res.text
    ids, _, _ = await left(db_copy, lead)
    if together:
        assert ids == [lead]
    else:
        [other] = [i for i in ids if i != lead]
        notes = await db_copy.query("select body from notes where lead_id = $1", [other])
        assert any("the same phone number but another name (Dana Lee)" in n["body"] for n in notes)


async def test_whatsapp_joins_the_lead_of_a_form(client_for, db_copy, lead):
    await db_copy.query("insert into channels (business_id, kind, phone_number) values ($1, 'whatsapp', $2)", [HARBOUR, NUMBER])
    clock = {"now": NOW}
    client = client_for(db=db_copy, whatsapp_secret=SECRET, now=lambda: clock["now"])
    for i, words in enumerate(("Do you have a discount for students?", "I'm Dana Lee", "And can you come on Friday?")):
        clock["now"] += 60_000
        body = json.dumps({"id": f"one:{i}", "type": "message", "channelNumber": NUMBER, "from": CUSTOMER, "name": None, "at": iso(clock["now"]),
                           "parts": [{"id": "p0", "kind": "text", "text": words}]}).encode()
        res = await client.post("/api/whatsapp/events", content=body, headers={"x-pulse-wa-signature": sign_event(SECRET, body, clock["now"])})
        assert res.status_code == 200, res.text
    ids, request, notes = await left(db_copy, lead)
    assert ids == [lead] and request == "A quote, please." and "discount for students" in notes


async def test_the_shared_phone_line_joins_too(client_for, db_copy, lead):
    client, n = client_for(db=db_copy, voice_events_secret=SECRET, now=lambda: NOW), 0
    [line] = await db_copy.query("select phone_number from channels where kind = 'voice' and business_id = $1", [HARBOUR])

    async def send(kind, **more):
        nonlocal n
        n += 1
        body = json.dumps({"id": f"line:{n}", "type": kind, "callId": "one-lead-call", **more}).encode()
        res = await client.post("/api/voice/events", content=body, headers={
            "x-pulse-voice-signature": sign_event(SECRET, body, NOW), "x-pulse-voice-attempt": "1"})
        assert res.status_code == 200, res.text

    await send("call.started", to=line["phone_number"])
    for words in ("1", "I want a call back", "Dana Lee", "5550190188", "About the quote."):
        await send("call.input", input=words)
    ids, request, notes = await left(db_copy, lead)
    assert ids == [lead] and request == "A quote, please." and "About the quote." in notes
    [call] = await db_copy.query("select lead_id, outcome from voice_calls where lead_id = $1", [lead])
    assert call["outcome"] == "callback"
