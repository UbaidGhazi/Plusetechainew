"""One customer, one open lead. A call saves its lead here, during the call (actions.py) and after it (summary.py):

- The same call asking again (a new demo time) updates its own lead.
- The same customer on another call, or already known from the website or WhatsApp, updates their open lead. The lead
  keeps its owner, status and name. What it said before moves to a note, so nothing is lost. The team is told again.
- When their last lead is booked or closed, a new lead starts, with a note that points to it.

Who the same customer is: customer_leads.py (the number they gave, or else the one they called from). Browser test
calls never touch a real lead.
"""

import hashlib
import uuid
from dataclasses import dataclass, field

from ...activity import log_activity
from ...clock import now_ms
from ...customer_leads import UNKNOWN, add_note, digits, earlier_lead_note, join_lead, lock_customer, same_customer
from ...notifications import enqueue_notifications, staff_of
from ...when import next_business_day, today_in

NEXT_ACTION = {"demo_request": "Book the demo", "callback": "Call back", "no_details": "Call back", "missed": "Call back"}
MAIL_KIND = {"demo_request": "phone_demo", "callback": "phone_message", "no_details": "phone_callback", "missed": "phone_callback"}


@dataclass
class PhoneCall:
    call_sid: str
    business_id: str
    caller: str | None  # the number they call from
    time_zone: str
    hours: dict | None
    started_at: int
    test: bool = False  # the admin's browser test phone
    can_transfer: bool = False
    second_try: bool = False  # already put back through once
    account_sid: str | None = None
    voice: str | None = None
    heard: list = field(default_factory=list)  # the transcript so far: [{role: "caller" | "agent", text}]
    memory: dict = field(default_factory=dict)  # what the actions remember during the call


def key_uuid(key):
    """A stable UUID for a text key: the lead's idempotency key column is a uuid."""
    h = bytearray(hashlib.sha1(f"deskavo-voice:{key}".encode()).digest()[:16])
    h[6], h[8] = h[6] & 0x0F | 0x50, h[8] & 0x3F | 0x80
    return str(uuid.UUID(bytes=bytes(h)))


async def leads_of_call(q, call, kinds=("demo_request", "callback")):
    """The leads this call made or updated. in_note: its words went to a note, not the request."""
    keys = {key_uuid(f"{call.call_sid}:{k}"): k for k in kinds}
    rows = await q.query(
        """select id, request, next_action, idempotency_key::text as key, false as in_note from leads
            where idempotency_key = any($1::uuid[])
           union all
           select l.id, l.request, l.next_action, a.details->>'key', coalesce((a.details->>'inNote')::boolean, false)
             from activity_log a join leads l on l.id = a.entity_id
            where a.business_id = $2 and a.action = 'lead.called_again' and a.created_at > now() - interval '1 day'
              and a.details->>'key' = any($1::text[])""",
        [list(keys), call.business_id])
    return [{**r, "kind": keys[r["key"]]} for r in rows]


async def _lead_of_caller(tx, call, contact):
    """The caller's newest lead, open ones first; None for a new customer or a test call."""
    if call.test:
        return None
    mine = [r["id"] for r in await leads_of_call(tx, call, tuple(NEXT_ACTION))]
    return await same_customer(tx, call.business_id, [contact.get("phone") or call.caller], contact.get("email"), mine,
                               name=contact.get("name"))


async def save_call_lead(tx, call, kind, contact, request, lead_mailer=None):
    """Saves what a call left, in one transaction. contact: name, phone, email. Returns {id, created, again}: again when
    it went on a lead from another call or channel."""
    key, next_action = key_uuid(f"{call.call_sid}:{kind}"), NEXT_ACTION[kind]
    name, phone, email = (contact.get(k) for k in ("name", "phone", "email"))
    await lock_customer(tx, call.business_id, digits(phone or call.caller) or email or call.call_sid)

    mine = (await leads_of_call(tx, call, (kind,)))[-1:]
    if mine and not mine[0]["in_note"] and mine[0]["next_action"] == next_action:
        await tx.query(
            """update leads set contact_name = case when $2::text is null or idempotency_key is distinct from $6 then contact_name
                                                    else $2 end,
                      contact_phone = coalesce($3, contact_phone), contact_email = coalesce($4, contact_email), request = $5,
                      version = version + 1, updated_at = now()
                where id = $1""", [mine[0]["id"], name, phone, email, request, key])
        return {"id": mine[0]["id"], "created": False, "again": False}

    [b] = await tx.query("select time_zone from businesses where id = $1", [call.business_id])
    due = next_business_day(today_in(b["time_zone"], now_ms()))

    async def tell_team(action, lead_id, again, **details):
        await log_activity(tx, action, call.business_id, entity_type="lead", entity_id=lead_id,
                           channel="phone", source="voice_agent", kind=kind, **details)
        await enqueue_notifications(tx, await staff_of(tx, call.business_id), "lead.new", lead_id, call.business_id)
        # Emailed to LEAD_ALERT_EMAIL once the call ends, so the email has the call summary too.
        if lead_mailer and not call.test:
            await lead_mailer.enqueue(tx, lead_id, call.business_id, MAIL_KIND[kind], again)

    known = await _lead_of_caller(tx, call, contact)
    if known and known["open"]:
        # A demo request, or the first real details of an unknown caller, becomes the lead's request. Anything else is
        # one more message on a request that stands.
        replaces = kind == "demo_request" or (kind == "callback" and known["contact_name"] == UNKNOWN)
        await join_lead(tx, known, contact, request, next_action, due, replaces, "called again")
        await tell_team("lead.called_again", known["id"], True, key=key, inNote=not replaces)
        return {"id": known["id"], "created": False, "again": True}

    [lead] = await tx.query(
        """insert into leads (business_id, channel, contact_name, contact_email, contact_phone, request, status, next_action,
                              due_date, idempotency_key)
           values ($1, 'phone', $2, $3, $4, $5, 'new', $6, $7, $8) returning id""",
        [call.business_id, name or UNKNOWN, email, phone, request, next_action, due, key])
    if known:
        await add_note(tx, lead["id"], earlier_lead_note(known))
    await tell_team("lead.created", lead["id"], False, test=call.test)
    return {"id": lead["id"], "created": True, "again": False}
