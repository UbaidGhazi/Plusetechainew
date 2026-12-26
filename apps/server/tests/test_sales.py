"""Brand, source, permission and sales stage of our own leads (docs/marketing-system-plan.md, step 1)."""

import asyncio

import pytest

from app.sales import clean_origin

from .conftest import PULSE, new_id
from .test_base import sign_in

HARBOUR_A = "00000062-0000-4000-8000-000000000002"
ORIGIN = {"source": "linkedin", "medium": "social", "campaign": "launch", "referrer": "www.linkedin.com"}
NOTHING = dict.fromkeys(ORIGIN)


def form(**more):
    return {"name": "Dana Example", "email": f"{new_id()}@example.test", "request": "Tell me more.", "consent": True,
            "idempotencyKey": new_id(), **more}


async def staff(client_for, db, email="sales@pulse.test"):
    client = client_for(business_id=PULSE)
    client.headers["x-csrf-token"] = await sign_in(client, db, email)
    return client


async def enquire(client_for, **more):
    res = await client_for(business_id=PULSE).post("/api/inquiries", json=form(**more))
    assert res.status_code == 201, res.text
    return res.json()["leadId"]


@pytest.mark.parametrize("origin", [None, "x", 5, [], {}, {"source": 5}, {"source": " "}, {"source": "x" * 101}, {"campaign": "me@home.test"}])
def test_a_strange_origin_is_left_out(origin):
    assert clean_origin(origin) == NOTHING


def test_an_origin_is_tidied():
    assert clean_origin({"source": " Google\x00\n Ads ", "other": "x"}) == {**NOTHING, "source": "Google Ads"}


async def test_the_form_saves_brand_source_and_permission_once(client_for, db):
    visitor, body = client_for(business_id=PULSE), form(origin=ORIGIN)
    first = await visitor.post("/api/inquiries", json=body)
    again = await visitor.post("/api/inquiries", json={**body, "origin": {"source": "other"}})
    assert (first.status_code, again.status_code) == (201, 200) and first.json() == again.json()
    client = await staff(client_for, db)
    sales = (await client.get(f"/api/leads/{first.json()['leadId']}/sales")).json()
    assert (sales["brand"], sales["stage"], sales["origin"], sales["version"]) == ("deskavo", "new", ORIGIN, 1)
    assert sales["consentAt"] and sales["consentFrom"] == "web_form" and sales["isTest"] is False


async def test_a_strange_origin_never_stops_an_enquiry(client_for, db):
    for origin in ("x", {"source": ["a"]}, {"source": "y" * 5000}):
        lead = await enquire(client_for, origin=origin)
        [row] = await db.query("select utm_source from lead_sales where lead_id = $1", [lead])
        assert row["utm_source"] is None


async def test_complaints_and_clients_leads_have_no_sales_facts(client_for, db):
    complaint = await enquire(client_for, complaintTopic="Billing", origin=ORIGIN)
    [channel] = await db.query("select site_key from channels where site_key is not null and business_id <> $1 limit 1", [PULSE])
    theirs = await enquire(client_for, siteKey=channel["site_key"], origin=ORIGIN)
    assert not await db.query("select 1 from lead_sales where lead_id = any($1::uuid[])", [[complaint, theirs]])
    admin = await staff(client_for, db, "admin@pulse.test")
    res = await admin.get(f"/api/leads/{theirs}/sales")
    assert (res.status_code, res.json()) == (200, None)
    assert (await admin.patch(f"/api/leads/{theirs}/sales", json={"version": 0, "isTest": True})).status_code == 404


async def test_a_stage_needs_evidence_and_leaves_a_note_and_history(client_for, db):
    client, lead = await staff(client_for, db), await enquire(client_for)
    url = f"/api/leads/{lead}/sales"
    res = await client.patch(url, json={"version": 1, "stage": "qualified"})
    assert res.status_code == 422 and "who decides" in res.json()["error"]["fieldErrors"]["evidence"][0]
    res = await client.patch(url, json={"version": 1, "stage": "qualified", "evidence": " Needs bookings; the owner decides. "})
    assert res.status_code == 200 and (res.json()["stage"], res.json()["version"]) == ("qualified", 2)
    notes = (await client.get(f"/api/leads/{lead}/notes")).json()
    assert [n["body"] for n in notes] == ["Qualified: Needs bookings; the owner decides."]
    entry = (await client.get(f"/api/leads/{lead}/history")).json()[-1]
    assert (entry["action"], entry["details"]) == ("lead.stage_changed", {"from": "new", "to": "qualified"})
    # Back to New needs no reason; a stale page, an unknown stage and an empty change are refused.
    assert (await client.patch(url, json={"version": 2, "stage": "new"})).json()["stage"] == "new"
    res = await client.patch(url, json={"version": 2, "stage": "lost", "evidence": "No budget"})
    assert res.status_code == 409 and res.json()["error"]["current"]["version"] == 3
    assert (await client.patch(url, json={"version": 3, "stage": "nope"})).status_code == 422
    assert (await client.patch(url, json={"version": 3})).status_code == 422


async def test_a_lead_without_facts_gets_them_with_its_first_change(client_for, db):
    client = await staff(client_for, db)
    res = await client.post("/api/leads", json={"businessId": PULSE, "name": "Sam Example", "phone": "555 010 0123", "request": "A demo.",
                                                "dueDate": "2030-01-05"})
    url = f"/api/leads/{res.json()['id']}/sales"
    before = (await client.get(url)).json()
    assert (before["brand"], before["stage"], before["version"], before["consentAt"]) == (None, "new", 0, None)
    # Two people at the same moment: one wins, the other is told.
    answers = await asyncio.gather(*(client.patch(url, json={"version": 0, "brand": "pulse", "isTest": True}) for _ in range(2)))
    assert sorted(r.status_code for r in answers) == [200, 409]
    after = (await client.get(url)).json()
    assert (after["brand"], after["isTest"], after["version"]) == ("pulse", True, 1)


async def test_only_our_own_staff_see_or_change_it(client_for, db):
    url = f"/api/leads/{await enquire(client_for)}/sales"
    assert (await client_for(business_id=PULSE).get(url)).status_code == 401
    client = await staff(client_for, db, "both@harbour.test")
    assert (await client.get(url)).status_code == 404
    assert (await client.patch(url, json={"version": 1, "isTest": True})).status_code == 404
    [own] = await db.query("select id from leads where business_id = $1 limit 1", [HARBOUR_A])
    assert (await client.get(f"/api/leads/{own['id']}/sales")).json() is None
    client = await staff(client_for, db)
    del client.headers["x-csrf-token"]
    assert (await client.patch(url, json={"version": 1, "isTest": True})).status_code == 403


async def test_one_customer_keeps_one_open_lead(client_for, db):
    """The form again, with the same email or the same number: one lead, nothing lost, and a stranger learns nothing."""
    visitor, email = client_for(business_id=PULSE), f"{new_id()}@example.test"
    first = (await visitor.post("/api/inquiries", json=form(email=email, phone="+1 416 555 0177", request="First words."))).json()
    again = await visitor.post("/api/inquiries", json=form(email=email.upper(), request="Second words.", name="Dana E."))
    by_phone = await visitor.post("/api/inquiries", json=form(phone="(416) 555-0177", request="Third words."))
    assert (again.status_code, by_phone.status_code) == (201, 201)
    assert {again.json()["leadId"], by_phone.json()["leadId"]} == {first["leadId"]}
    assert len({first["reference"], again.json()["reference"], by_phone.json()["reference"]}) == 3
    [lead] = await db.query("select request, contact_name, channel from leads where id = $1", [first["leadId"]])
    assert lead == {"request": "Third words.", "contact_name": "Dana Example", "channel": "web_form"}
    notes = "\n".join(n["body"] for n in await db.query("select body from notes where lead_id = $1", [first["leadId"]]))
    assert "First words." in notes and "Second words." in notes and "Name given this time: Dana E." in notes
    client = await staff(client_for, db)
    found = (await client.get("/api/leads", params={"q": again.json()["reference"].lower()})).json()["items"]
    assert [x["id"] for x in found] == [first["leadId"]]
    # Another business never shares it, and after the lead is done a new one starts.
    [channel] = await db.query("select site_key from channels where site_key is not null and business_id <> $1 limit 1", [PULSE])
    assert await enquire(client_for, email=email, siteKey=channel["site_key"]) != first["leadId"]
    await db.query("update leads set status = 'closed' where id = $1", [first["leadId"]])
    later = await enquire(client_for, email=email, request="A year later.")
    assert later != first["leadId"]
    [note] = await db.query("select body from notes where lead_id = $1", [later])
    assert note["body"] == f"This customer has an earlier lead: {first['reference']}."


async def test_a_complaint_stays_on_top_of_a_later_request(client_for, db):
    email = f"{new_id()}@example.test"
    lead = await enquire(client_for, email=email, complaintTopic="Billing", request="Charged twice.")
    assert await enquire(client_for, email=email, request="What does it cost?") == lead
    [row] = await db.query("select request from leads where id = $1", [lead])
    assert row["request"].startswith("Complaint (Billing)")
