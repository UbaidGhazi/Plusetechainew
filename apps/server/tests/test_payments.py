"""Card payments with a stand-in for Stripe: nothing here reaches the real one."""

import hashlib
import hmac
import json
from urllib.parse import parse_qsl

import httpx
import pytest

from app import background
from app.auth.passwords import totp
from app.clock import now_ms
from app.main import Settings, build_app
from app.payments import Payments, payments_from_env, signature_ok

from .conftest import ORIGIN
from .http_steps import T_HARBOUR

NOW, SECRET, CODES = now_ms(), "whsec_test", "JBSWY3DPEHPK3PXP"


class Mail:
    """Keeps the emails instead of sending them."""

    name = "smtp"

    def __init__(self):
        self.sent, self.down = [], False

    async def send(self, **email):
        if self.down:
            raise ConnectionError
        self.sent.append(email)


class Stripe:
    """Answers like Stripe, and remembers what it was asked."""

    def __init__(self):
        self.asked, self.down = [], False
        self.subscription = {"status": "active", "latest_invoice": {"status": "paid"}}
        self.invoices = {}

    def bill(self, id, customer, amount, setup=0, status="paid"):
        lines = [{"amount": amount - setup, "parent": {"type": "subscription_item_details"}},
                 *([{"amount": setup, "parent": {"type": "invoice_item_details"}}] if setup else [])]
        self.invoices[id] = {"id": id, "customer": customer, "status": status, "amount_paid": amount if status == "paid" else 0,
                             "status_transitions": {"paid_at": NOW // 1000}, "lines": {"data": lines}}

    def __call__(self, request):
        path = request.url.path.removeprefix("/v1/")
        self.asked.append((request.method, path, dict(parse_qsl(request.content.decode())), request.headers))
        if self.down:
            return httpx.Response(500, json={"error": {"code": "api_error"}})
        if path == "billing_portal/configurations":
            return httpx.Response(200, json={"data": []} if request.method == "GET" else {"id": "bpc_1"})
        if path.startswith("invoices/"):
            return httpx.Response(200, json=self.invoices[path.split("/")[1]])
        if request.method == "GET":
            return httpx.Response(200, json=self.subscription)
        return httpx.Response(200, json={"url": f"https://stripe.test/{path}"})


@pytest.fixture
async def shop(db_copy):
    stripe, db, mail = Stripe(), db_copy, Mail()
    payments = Payments(db, httpx.AsyncClient(transport=httpx.MockTransport(stripe)), "sk_test_x", SECRET, ORIGIN)
    app = build_app(Settings(db=db, now=lambda: NOW, payments=payments, account_sender=mail, team_email="team@deskavo.test",
                              app_url=ORIGIN, demo_sign_in=("demo", CODES)))

    class Shop:
        pass

    s = Shop()
    s.db, s.stripe, s.app, s.mail = db, stripe, app, mail

    async def sign_in(email):
        http = httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url=ORIGIN)
        r = await http.post("/api/auth/login", json={"email": email, "password": "demo"})
        if "user" not in r.json():
            r = await http.post("/api/auth/mfa", json={"code": totp(CODES, NOW)})
        assert r.status_code == 200 and "user" in r.json(), r.text
        http.headers["x-csrf-token"] = (await http.get("/api/auth/csrf")).json()["token"]
        return http

    async def event(kind, thing, secret=SECRET, at=NOW, **more):
        body = json.dumps({"type": kind, "livemode": False, "data": {"object": thing}, **more}).encode()
        sign = hmac.new(secret.encode(), f"{at // 1000}.".encode() + body, hashlib.sha256).hexdigest()
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app, raise_app_exceptions=False), base_url=ORIGIN) as http:
            return await http.post("/api/stripe/events", content=body, headers={"stripe-signature": f"t={at // 1000},v1={'0' * 64},v1={sign}"})

    async def account():
        return (await db.query("""select setup_fee_received as setup, invoice_status as invoice, stripe_customer_id as customer,
                                         stripe_subscription_id as subscription, status from tenants where id = $1""", [T_HARBOUR]))[0]

    async def paid(subscription="sub_1", setup="1"):
        return await event("checkout.session.completed", {
            "mode": "subscription", "client_reference_id": T_HARBOUR, "customer": "cus_1", "subscription": subscription,
            "payment_status": "paid", "metadata": {"setup": setup}})

    s.sign_in, s.event, s.account, s.paid = sign_in, event, account, paid
    await db.query("""update tenants set setup_fee_cents = 14900, monthly_rate_cents = 7900, setup_fee_received = false,
                             invoice_status = 'not_sent' where id = $1""", [T_HARBOUR])
    return s


async def test_the_owner_pays_and_is_marked_paid(shop):
    owner = await shop.sign_in("both@harbour.test")
    account = (await owner.get("/api/app/billing")).json()["account"]
    assert account["cardAvailable"] and not account["paysByCard"] and (account["setupCents"], account["monthlyCents"]) == (14900, 7900)
    first = await owner.post("/api/app/billing/checkout")
    assert first.json() == {"url": "https://stripe.test/checkout/sessions"}
    await owner.post("/api/app/billing/checkout")
    (_, _, form, headers), (_, _, _, again) = shop.stripe.asked
    assert headers["idempotency-key"] == again["idempotency-key"] and headers["authorization"] == "Bearer sk_test_x"
    assert form["client_reference_id"] == T_HARBOUR and form["customer_email"] == "both@harbour.test" and form["mode"] == "subscription"
    assert (form["line_items[0][price_data][unit_amount]"], form["line_items[0][price_data][recurring][interval]"]) == ("7900", "month")
    assert form["line_items[1][price_data][unit_amount]"] == "14900" and "line_items[1][price_data][recurring][interval]" not in form
    assert (await owner.post("/api/app/billing/portal")).status_code == 409  # no card yet

    assert (await shop.paid()).status_code == 200
    assert (await shop.paid()).status_code == 200  # the same event twice
    assert await shop.account() == {"setup": True, "invoice": "paid", "customer": "cus_1", "subscription": "sub_1", "status": "active"}
    assert len(await shop.db.query("select 1 from activity_log where action = 'billing.updated' and details->>'by' = 'stripe'")) == 1
    assert (await owner.get("/api/app/billing")).json()["account"]["paysByCard"]
    assert (await owner.post("/api/app/billing/checkout")).status_code == 409  # never a second subscription
    assert (await owner.post("/api/app/billing/portal")).json()["url"].endswith("billing_portal/sessions")
    assert shop.stripe.asked[-1][2]["configuration"] == "bpc_1" and shop.stripe.asked[-1][2]["customer"] == "cus_1"


async def test_what_stripe_says_now_counts_not_the_order_of_events(shop):
    await shop.paid()
    shop.stripe.subscription = {"status": "past_due", "latest_invoice": {"status": "open"}}
    await shop.event("invoice.payment_failed", {"customer": "cus_1"})
    assert (await shop.account())["invoice"] == "overdue"
    shop.stripe.subscription = {"status": "active", "latest_invoice": {"status": "paid"}}
    await shop.event("invoice.paid", {"customer": "cus_1"})
    await shop.event("invoice.payment_failed", {"customer": "cus_1"})  # an old one, late
    assert (await shop.account())["invoice"] == "paid"
    shop.stripe.down = True
    assert (await shop.event("invoice.paid", {"customer": "cus_1"})).status_code == 500  # Stripe sends it again later
    shop.stripe.down, shop.stripe.subscription = False, {"status": "canceled"}
    await shop.event("customer.subscription.deleted", {"customer": "cus_1"})
    assert (await shop.account())["subscription"] is None
    assert await shop.db.query("select 1 from activity_log where action = 'billing.card_stopped' and tenant_id = $1", [T_HARBOUR])


async def test_a_second_subscription_is_reported_not_kept(shop):
    await shop.paid()
    await shop.paid("sub_2")
    assert (await shop.account())["subscription"] == "sub_1"
    assert await shop.db.query("select 1 from activity_log where action = 'billing.card_duplicate' and level = 'error'")


async def test_events_must_be_signed_fresh_and_ours(shop):
    done = {"mode": "subscription", "client_reference_id": T_HARBOUR, "customer": "cus_9", "subscription": "sub_9", "payment_status": "paid"}
    kind = "checkout.session.completed"
    assert (await shop.event(kind, done, secret="other")).status_code == 401
    assert (await shop.event(kind, done, at=NOW - 301_000)).status_code == 401
    assert (await shop.event(kind, done, livemode=True)).status_code == 200  # a live event at a test server: ignored
    assert (await shop.event(kind, {**done, "client_reference_id": "someone else's"})).status_code == 200
    assert (await shop.event(kind, {**done, "client_reference_id": "00000074-0000-4000-8000-000000000099"})).status_code == 200
    assert (await shop.event("invoice.paid", {"customer": "cus_unknown"})).status_code == 200
    assert (await shop.account())["subscription"] is None
    assert not signature_ok(SECRET, b"{}", None, NOW) and not signature_ok(SECRET, b"{}", "t=x,v1=é", NOW)


async def test_only_the_owner_pays_and_a_cancelled_account_is_not_charged(shop):
    staff, admin = await shop.sign_in("a@harbour.test"), await shop.sign_in("admin@pulse.test")
    for http in (staff, admin):
        for page in ("checkout", "portal"):
            assert (await http.post(f"/api/app/billing/{page}")).status_code in (403, 404)
    await shop.paid()
    shop.stripe.down = True
    cancel = {"action": "cancel"}
    assert (await admin.post(f"/api/admin/tenants/{T_HARBOUR}/status", json=cancel)).status_code == 503
    assert (await shop.account())["status"] == "active"  # nothing changed: it would still be charged
    shop.stripe.down = False
    assert (await admin.get(f"/api/admin/tenants/{T_HARBOUR}")).json()["paysByCard"]
    assert (await admin.post(f"/api/admin/tenants/{T_HARBOUR}/status", json=cancel)).json()["paysByCard"] is False
    assert shop.stripe.asked[-1][:2] == ("DELETE", "subscriptions/sub_1")
    assert (await shop.account())["subscription"] is None


async def test_settings_and_when_stripe_is_away(shop):
    owner = await shop.sign_in("both@harbour.test")
    shop.stripe.down = True
    r = await owner.post("/api/app/billing/checkout")
    assert r.status_code == 503 and "not available right now" in r.json()["error"]["message"]
    shop.app.state.payments = None
    assert (await owner.post("/api/app/billing/checkout")).status_code == 503
    assert not (await owner.get("/api/app/billing")).json()["account"]["cardAvailable"]
    both = {"STRIPE_SECRET_KEY": "sk_live_x", "STRIPE_WEBHOOK_SECRET": "w"}
    assert payments_from_env({}, None, None, "") is None and payments_from_env({"STRIPE_SECRET_KEY": "sk_test_x"}, None, None, "") is None
    assert payments_from_env(both, None, None, "") is None  # a live key on a developer's computer
    assert payments_from_env({**both, "NODE_ENV": "production"}, None, None, "").live


ASK = {"planCode": "ai_receptionist", "name": "Ada Visitor", "email": "ada@shop.test", "businessName": "Ada's Shop",
       "timeZone": "America/Toronto", "consent": True, "idempotencyKey": "7b0c1f0e-3a55-4b06-9f0e-0a8f5f3b1c11"}


async def ask(shop, **more):
    """A visitor sends a plan request. Gives their browser and the answer."""
    http = httpx.AsyncClient(transport=httpx.ASGITransport(shop.app), base_url=ORIGIN)
    return http, (await http.post("/api/plan-requests", json={**ASK, **more})).json()


async def request_paid(shop, request, subscription="sub_r"):
    return await shop.event("checkout.session.completed", {
        "mode": "subscription", "client_reference_id": request, "customer": "cus_r", "subscription": subscription,
        "payment_status": "paid", "amount_total": 22800, "metadata": {"setup": "1", "kind": "plan_request"}})


async def test_a_visitor_pays_for_a_plan_and_gets_a_paid_account(shop):
    http, sent = await ask(shop)
    assert (await http.post(f"/api/plan-requests/{sent['pay']}/checkout")).json() == {"url": "https://stripe.test/checkout/sessions"}
    form = shop.stripe.asked[-1][2]
    assert (form["line_items[0][price_data][unit_amount]"], form["line_items[1][price_data][unit_amount]"]) == ("7900", "14900")
    assert form["client_reference_id"] == sent["pay"] and form["metadata[kind]"] == "plan_request" and form["customer_email"] == ASK["email"]
    assert form["success_url"] == f"{ORIGIN}/signup?paid={sent['reference']}&email=1&test=1" and sent["test"] is True
    assert (await http.post("/api/plan-requests/00000000-0000-4000-8000-000000000000/checkout")).status_code == 404

    for _ in range(2):  # the same event twice
        assert (await request_paid(shop, sent["pay"])).status_code == 200
    assert (await http.post(f"/api/plan-requests/{sent['pay']}/checkout")).status_code == 409
    assert "pay" not in (await http.post("/api/plan-requests", json=ASK)).json()  # sent again: nothing left to pay

    admin = await shop.sign_in("admin@pulse.test")
    [shown] = [r for r in (await admin.get("/api/admin/plan-requests")).json()["items"] if r["ref"] == sent["reference"]]
    assert shown["paidAt"]
    approve = {"decision": "approve", "planCode": "website_lead_desk", "businessName": "Ada's Shop", "timeZone": "America/Toronto",
               "ownerName": "Ada Visitor", "ownerEmail": ASK["email"], "billingDay": 1}
    where = f"/api/admin/plan-requests/{sent['pay']}/decision"
    assert (await admin.post(where, json=approve)).status_code == 422  # another plan than the one paid for
    done = (await admin.post(where, json={**approve, "planCode": "ai_receptionist"})).json()
    await background.settle()
    [t] = await shop.db.query("""select status, setup_fee_received, invoice_status, stripe_customer_id, stripe_subscription_id
                                   from tenants where id = $1""", [done["tenantId"]])
    assert t == {"status": "onboarding", "setup_fee_received": True, "invoice_status": "paid", "stripe_customer_id": "cus_r",
                 "stripe_subscription_id": "sub_r"}


async def test_a_rejected_request_is_not_charged_again(shop):
    _, sent = await ask(shop)
    await request_paid(shop, sent["pay"])
    await request_paid(shop, sent["pay"], "sub_second")
    assert await shop.db.query("select 1 from activity_log where action = 'billing.card_duplicate'")
    admin = await shop.sign_in("admin@pulse.test")
    where = f"/api/admin/plan-requests/{sent['pay']}/decision"
    shop.stripe.down = True
    assert (await admin.post(where, json={"decision": "reject"})).status_code == 503
    assert (await shop.db.query("select status from plan_requests where id = $1", [sent["pay"]]))[0]["status"] == "pending"
    shop.stripe.down = False
    assert (await admin.post(where, json={"decision": "reject"})).json()["status"] == "rejected"
    assert shop.stripe.asked[-1][:2] == ("DELETE", "subscriptions/sub_r")


async def test_approved_first_and_paid_afterwards(shop):
    _, sent = await ask(shop)
    admin = await shop.sign_in("admin@pulse.test")
    done = (await admin.post(f"/api/admin/plan-requests/{sent['pay']}/decision", json={
        "decision": "approve", "planCode": "ai_receptionist", "businessName": "Ada's Shop", "timeZone": "America/Toronto",
        "ownerName": "Ada Visitor", "ownerEmail": ASK["email"], "billingDay": 1})).json()
    await request_paid(shop, sent["pay"])  # Stripe's page was still open
    [t] = await shop.db.query("select setup_fee_received, stripe_subscription_id from tenants where id = $1", [done["tenantId"]])
    assert t == {"setup_fee_received": True, "stripe_subscription_id": "sub_r"}
    shop.app.state.payments = None
    http, sent = await ask(shop, email="other@shop.test", idempotencyKey="7b0c1f0e-3a55-4b06-9f0e-0a8f5f3b1c12")
    assert "pay" not in sent  # card payments are off: the request alone, as before


async def test_the_customer_and_the_team_are_emailed_once_after_paying(shop):
    _, sent = await ask(shop, businessName="Ada <b>Shop</b>", phone="416 555 0142", note="Call after 5")
    await background.settle()
    assert shop.mail.sent == []  # nothing before the payment
    for _ in range(2):  # the same event twice
        await request_paid(shop, sent["pay"])
    await background.settle()
    [customer, team] = shop.mail.sent
    ref = sent["reference"]
    assert (customer["to"], team["to"]) == (ASK["email"], "team@deskavo.test") and ref in customer["subject"] and ref in team["subject"]
    for part in ("Dear Ada Visitor,", f"Reference number: {ref}", "Business: Ada <b>Shop</b>", "Phone: 416 555 0142", "Plan: AI Receptionist",
                 "Monthly price: C$79, before tax", "Paid today: C$228.00", "within 24 business hours", "test payment: no money was taken"):
        assert part in customer["text"], part
    assert "Ada &lt;b&gt;Shop&lt;/b&gt;" in customer["html"] and "<b>Shop" not in customer["html"]  # what a visitor types stays text
    assert f"{ORIGIN}/admin/approvals" in team["text"] and team["subject"].startswith("TEST: ")


async def test_an_email_that_fails_is_sent_later(shop):
    shop.mail.down = True
    _, sent = await ask(shop)
    await request_paid(shop, sent["pay"])
    await background.settle()
    rows = await shop.db.query("select kind, status, attempts, last_error from plan_request_emails order by kind")
    assert [(r["status"], r["attempts"], r["last_error"]) for r in rows] == [("pending", 1, "ConnectionError")] * 2
    shop.mail.down = False
    mailer = shop.app.state.plan_mailer
    assert await mailer.deliver_pending() == 0  # not yet: it waits a minute
    mailer.now = lambda: NOW + 3600_000
    assert await mailer.deliver_pending() == 2 and len(shop.mail.sent) == 2
    assert await mailer.deliver_pending() == 0


async def test_the_overview_shows_what_was_paid_by_card(shop):
    http, sent = await ask(shop)
    admin = await shop.sign_in("admin@pulse.test")

    async def revenue():
        return (await admin.get("/api/admin/overview")).json()["revenue"]

    before = await revenue()
    assert before["byCard"] == {"thisMonthCents": 0, "setupThisMonthCents": 0, "totalCents": 0, "test": True}
    shop.stripe.bill("in_1", "cus_9", 22800, setup=14900)
    shop.stripe.bill("in_2", "cus_9", 7900)
    shop.stripe.bill("in_3", "cus_9", 7900, status="open")
    shop.stripe.bill("in_4", "cus_stranger", 5000)
    paid = {"mode": "subscription", "client_reference_id": sent["pay"], "customer": "cus_9", "subscription": "sub_9", "invoice": "in_1",
            "payment_status": "paid", "metadata": {"kind": "plan_request", "setup": "1"}}
    await shop.event("invoice.paid", {"id": "in_1", "customer": "cus_9"})  # Stripe may send this one first
    assert (await revenue())["byCard"]["totalCents"] == 0  # not known to be ours yet
    await shop.event("checkout.session.completed", paid)
    await shop.event("checkout.session.completed", paid)  # twice
    assert (await revenue())["byCard"] == {"thisMonthCents": 22800, "setupThisMonthCents": 14900, "totalCents": 22800, "test": True}
    for i in ("in_2", "in_2", "in_3", "in_4"):
        await shop.event("invoice.paid", {"id": i, "customer": shop.stripe.invoices[i]["customer"]})
    assert (await revenue())["byCard"]["totalCents"] == 30700

    # Approved: the paying account counts while it is still setting up, and the admin hears if the invitation went out.
    [asked] = [r for r in (await admin.get("/api/admin/plan-requests")).json()["items"] if r["ref"] == sent["reference"]]
    body = {"decision": "approve", "planCode": asked["planCode"], "businessName": "Paid Shop", "timeZone": "America/Toronto",
            "ownerName": "Pat", "ownerEmail": "pat-owner@new.test", "billingDay": 1}
    done = await admin.post(f"/api/admin/plan-requests/{asked['id']}/decision", json=body)
    assert done.status_code == 200 and done.json()["invite"] == "sent" and shop.mail.sent[-1]["to"] == "pat-owner@new.test"
    after, [t] = await revenue(), await shop.db.query("select status, monthly_rate_cents as rate from tenants where name = 'Paid Shop'")
    assert t["status"] == "onboarding" and after["mrrCents"] == before["mrrCents"] + t["rate"]
    assert after["byCard"]["totalCents"] == 30700  # the account and the request share the customer: counted once
    # A test account at C$0 pays nothing, so it is not counted as paying.
    await shop.db.query("update tenants set monthly_rate_cents = 0 where name = 'Paid Shop'")
    assert (await revenue())["payingBusinesses"] == before["payingBusinesses"] == after["payingBusinesses"] - 1


async def test_the_admin_hears_when_the_invitation_did_not_go_out(shop):
    _, sent = await ask(shop)
    admin = await shop.sign_in("admin@pulse.test")
    shop.mail.down = True
    [asked] = [r for r in (await admin.get("/api/admin/plan-requests")).json()["items"] if r["ref"] == sent["reference"]]
    body = {"decision": "approve", "planCode": asked["planCode"], "businessName": "Quiet Shop", "timeZone": "America/Toronto",
            "ownerName": "Pat", "ownerEmail": "quiet@new.test", "billingDay": 1}
    assert (await admin.post(f"/api/admin/plan-requests/{asked['id']}/decision", json=body)).json()["invite"] == "not_sent"
