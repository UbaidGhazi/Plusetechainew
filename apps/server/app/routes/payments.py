"""Paying by card (payments.py): the owner's way to Stripe's pages, and Stripe's signed events."""

import json
from typing import Annotated

from fastapi import APIRouter, Request

from ..auth.guard import Caller, guard
from ..errors import ApiError
from ..payments import UNAVAILABLE, signature_ok

router = APIRouter()
Owner = Annotated[Caller, guard("owner", screen="billing", rate="auth")]


def _payments(request):
    if not request.app.state.payments:
        raise ApiError(503, message=UNAVAILABLE)
    return request.app.state.payments


@router.post("/api/app/billing/checkout")
async def checkout(request: Request, caller: Owner):
    return await _payments(request).checkout(caller.user["tenantId"], caller.user["email"], request.app.state.settings.now())


@router.post("/api/app/billing/portal")
async def portal(request: Request, caller: Owner):
    return await _payments(request).portal(caller.user["tenantId"])


@router.post("/api/stripe/events")
async def event(request: Request, _: Annotated[Caller, guard("visitor", cross_site=True, rate="events", max_bytes=512 * 1024)]):
    """Any answer but 200 makes Stripe send the event again, for up to three days."""
    payments, raw = _payments(request), await request.body()
    if not signature_ok(payments.webhook_secret, raw, request.headers.get("stripe-signature"), request.app.state.settings.now()):
        raise ApiError(401)
    await payments.handle(json.loads(raw))
    return {"received": True}
