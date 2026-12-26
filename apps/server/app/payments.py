"""Card payments: an account's setup fee and monthly rate, through Stripe's own pages. Card details never reach Deskavo.

The owner pays on Stripe's page (Checkout) and changes the card or finds invoices there too (the customer portal). Stripe
then sends signed events. An event only says that something changed: what is true now is read from Stripe, so an event that
comes twice, late or out of order does no harm.
"""

import hashlib
import hmac
import re
import uuid

import httpx

from .activity import log_activity
from .background import error_code, log
from .errors import ApiError

API = "https://api.stripe.com/v1"
API_VERSION = "2026-12-16.endive"
TOLERANCE_SECONDS = 300
UNAVAILABLE = "Card payments are not available right now. Try again in a few minutes."
# What the subscription's state means for the account's latest invoice.
OVERDUE = {"past_due", "unpaid"}
ENDED = {"canceled", "incomplete_expired"}


class StripeError(Exception):
    def __init__(self, status, code):
        super().__init__(f"{status} {code}")
        self.status, self.code = status, code


def signature_ok(secret, body: bytes, header, now) -> bool:
    """Stripe-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">, with several v1 while a secret is replaced."""
    parts = [p.strip().split("=", 1) for p in (header or "").split(",") if "=" in p]
    t = next((v for k, v in parts if k == "t"), "")
    if not re.fullmatch(r"[0-9]{1,12}", t) or abs(now / 1000 - int(t)) > TOLERANCE_SECONDS:
        return False
    right = hmac.new(secret.encode(), f"{t}.".encode() + body, hashlib.sha256).hexdigest().encode()
    return any([hmac.compare_digest(right, v.encode()) for k, v in parts if k == "v1"])


class Payments:
    def __init__(self, db, http, key, webhook_secret, app_url, tax=False):
        self.db, self.http, self.key, self.webhook_secret = db, http, key, webhook_secret
        self.app_url, self.tax = app_url.rstrip("/"), tax
        self.live = "_live_" in key

    async def _call(self, method, path, data=None, once=None):
        """once: the same key twice makes one thing, not two."""
        headers = {"Authorization": f"Bearer {self.key}", "Stripe-Version": API_VERSION, **({"Idempotency-Key": once} if once else {})}
        r = await self.http.request(method, f"{API}/{path}", headers=headers, timeout=15,
                                    **({"params": data} if method == "GET" else {"data": data or {}}))
        answer = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
        if r.is_error:
            error = answer.get("error") or {}
            raise StripeError(r.status_code, error.get("code") or error.get("param") or "error")
        return answer

    async def _page(self, *args, **more):
        try:
            return {"url": (await self._call(*args, **more))["url"]}
        except (StripeError, httpx.HTTPError, KeyError, ValueError) as err:
            raise self._unavailable(err) from err

    @staticmethod
    def _unavailable(err):
        log.warning("payments: Stripe did not open a page (%s)", err if isinstance(err, StripeError) else error_code(err))
        return ApiError(503, message=UNAVAILABLE)

    async def checkout(self, tenant_id, email, now):
        """Stripe's page where the owner pays: the setup fee, if it is still open, and the first month."""
        [t] = await self.db.query(
            """select name, status, internal, setup_fee_cents, setup_fee_received, monthly_rate_cents, stripe_customer_id,
                      stripe_subscription_id from tenants where id = $1""", [tenant_id])
        if t["stripe_subscription_id"]:
            raise ApiError(409, message="This account already pays by card.")
        if t["internal"] or t["status"] not in ("active", "onboarding") or not t["monthly_rate_cents"]:
            raise ApiError(409, message="This account cannot be paid by card. Contact Deskavo.")
        setup = 0 if t["setup_fee_received"] else t["setup_fee_cents"]
        lines = [("Deskavo monthly plan", t["monthly_rate_cents"], True), *([("Deskavo one-time setup", setup, False)] if setup else [])]
        form = {
            "mode": "subscription", "client_reference_id": tenant_id, "allowed_payment_method_types[0]": "card",
            # Plain card payments, Deskavo is the seller. Stripe's Managed Payments (Stripe sells, for a higher fee) stays off.
            "managed_payments[enabled]": "false",
            "adaptive_pricing[enabled]": "false",  # always C$, also for a visitor from abroad
            "success_url": f"{self.app_url}/app/billing?card=done", "cancel_url": f"{self.app_url}/app/billing",
            "metadata[setup]": "1" if setup else "0", "subscription_data[metadata][account]": tenant_id,
            "subscription_data[description]": f"Deskavo for {t['name']}"[:200],
        }
        for i, (name, cents, monthly) in enumerate(lines):
            price = f"line_items[{i}][price_data]"
            form |= {f"line_items[{i}][quantity]": "1", f"{price}[currency]": "cad", f"{price}[unit_amount]": str(cents),
                     f"{price}[product_data][name]": name, f"{price}[tax_behavior]": "exclusive"}
            if monthly:
                form[f"{price}[recurring][interval]"] = "month"
        form |= {"customer": t["stripe_customer_id"]} if t["stripe_customer_id"] else {"customer_email": email}
        if self.tax:
            form["automatic_tax[enabled]"] = "true"
            if t["stripe_customer_id"]:
                form["customer_update[address]"] = "auto"
        # Two clicks, or two tabs, within the hour open the same page: nobody pays twice.
        same = hashlib.sha256(repr(sorted(form.items())).encode()).hexdigest()[:32]
        return await self._page("POST", "checkout/sessions", form, once=f"checkout-{same}-{now // 3_600_000}")

    async def portal(self, tenant_id):
        """Stripe's page for the card and the invoices."""
        [t] = await self.db.query("select stripe_customer_id from tenants where id = $1", [tenant_id])
        if not t["stripe_customer_id"]:
            raise ApiError(409, message="This account does not pay by card yet.")
        # What the page offers: the card and the invoices. Plans and cancelling go through Deskavo.
        offers = {"features[payment_method_update][enabled]": "true", "features[invoice_history][enabled]": "true", "metadata[deskavo]": "1"}
        try:
            made = (await self._call("GET", "billing_portal/configurations", {"active": "true", "limit": "100"}))["data"]
            ours = next((c for c in made if (c.get("metadata") or {}).get("deskavo") == "1"), None)
            ours = ours or await self._call("POST", "billing_portal/configurations", offers, once="deskavo-portal-1")
        except (StripeError, httpx.HTTPError, KeyError, ValueError) as err:
            raise self._unavailable(err) from err
        return await self._page("POST", "billing_portal/sessions", {
            "customer": t["stripe_customer_id"], "configuration": ours["id"], "return_url": f"{self.app_url}/app/billing"})

    async def stop(self, subscription_id):
        """No more charges, from now on. Nothing is refunded."""
        try:
            await self._call("DELETE", f"subscriptions/{subscription_id}")
        except StripeError as err:
            if err.code != "resource_missing":  # missing: it has ended already
                raise

    # ---- events ----

    async def handle(self, event):
        thing = (event.get("data") or {}).get("object") or {}
        if event.get("livemode") is not self.live:
            return  # a test event at the live server, or the other way round
        match event.get("type"):
            case "checkout.session.completed" if thing.get("mode") == "subscription":
                await self._paid_first(thing)
            case "invoice.paid" | "invoice.payment_failed" | "customer.subscription.updated" | "customer.subscription.deleted":
                await self._refresh("stripe_customer_id = $1", thing.get("customer"))

    async def _paid_first(self, session):
        tenant, subscription = session.get("client_reference_id"), session.get("subscription")
        try:
            uuid.UUID(tenant or "")
        except ValueError:
            return  # not made by Deskavo
        async with self.db.transaction() as tx:
            rows = await tx.query("select stripe_subscription_id from tenants where id = $1 for update", [tenant])
            if not rows:
                return
            known = rows[0]["stripe_subscription_id"]
            if known and known != subscription:
                # Someone must refund one of them in Stripe.
                await log_activity(tx, "billing.card_duplicate", tenant_id=tenant, entity_type="tenant", entity_id=tenant, level="error")
                return
            await tx.query("update tenants set stripe_customer_id = $2, stripe_subscription_id = $3 where id = $1",
                           [tenant, session.get("customer"), subscription])
            if session.get("payment_status") == "paid" and (session.get("metadata") or {}).get("setup") == "1":
                await tx.query("update tenants set setup_fee_received = true where id = $1", [tenant])
        await self._refresh("id = $1", tenant)

    async def _refresh(self, which, value):
        """Writes down what Stripe says now. The account is locked meanwhile, so an older answer never overwrites a newer one."""
        async with self.db.transaction() as tx:
            rows = await tx.query(f"""select id, stripe_subscription_id, setup_fee_received, invoice_status from tenants
                                       where {which} and stripe_subscription_id is not null for update""", [value])
            if not rows:
                return
            [t] = rows
            about = {"tenant_id": t["id"], "entity_type": "tenant", "entity_id": t["id"]}
            sub = await self._call("GET", f"subscriptions/{t['stripe_subscription_id']}", {"expand[]": "latest_invoice"})
            if sub["status"] in ENDED:
                await tx.query("update tenants set stripe_subscription_id = null where id = $1", [t["id"]])
                await log_activity(tx, "billing.card_stopped", level="warning", **about)
                return
            invoice = (sub.get("latest_invoice") or {}).get("status")
            status = "overdue" if sub["status"] in OVERDUE else {"paid": "paid", "open": "sent"}.get(invoice, t["invoice_status"])
            if status != t["invoice_status"]:
                await tx.query("update tenants set invoice_status = $2 where id = $1", [t["id"], status])
                await log_activity(tx, "billing.updated", level="warning" if status == "overdue" else "info",
                                   setupFeeReceived=t["setup_fee_received"], invoiceStatus=status, by="stripe", **about)


def payments_from_env(env, db, http, app_url):
    key, secret = env.get("STRIPE_SECRET_KEY"), env.get("STRIPE_WEBHOOK_SECRET")
    if not key:
        return None
    if not secret:
        log.error("STRIPE_SECRET_KEY is set but not STRIPE_WEBHOOK_SECRET: card payments stay off.")
        return None
    if "_live_" in key and env.get("NODE_ENV") != "production":
        log.error("STRIPE_SECRET_KEY is a live key: only the live server may use it. Card payments stay off.")
        return None
    return Payments(db, http, key, secret, app_url, env.get("STRIPE_TAX") == "on")
