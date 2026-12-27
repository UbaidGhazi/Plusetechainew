"""Delivers the chat agent's outbox (docs/agent.md, step 5): each demo request, appointment request or "talk to a
person" becomes one lead in the business's dashboard, with a short summary of the chat, and the staff get an
alert, all in one transaction.

- One customer, one open lead: a visitor who already has an open lead gets no second one (customer_leads.py).
- Exactly one lead per request: the outbox row's id is the lead's idempotency key, so a retry after a crash finds
  the lead instead of making a second one.
- A failure is retried with a growing delay; after MAX_ATTEMPTS the row waits in "review" and the activity log
  says so (agent.request_failed). Nothing is lost.
- No contact details in logs: only ids, kinds and error codes.
"""

from ...activity import log_activity
from ...background import Delivery, error_code, log
from ...clock import iso, now_ms
from ...customer_leads import add_note, digits, earlier_lead_note, join_lead, lock_customer, same_customer
from ...notifications import enqueue_notifications, staff_of
from ...shared import DATA, plan_by_code
from ...when import next_business_day, today_in

MAX_ATTEMPTS = 5
RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 3600_000]

WHAT = {
    "demo_request": "Requested a demo in the website chat.",
    "appointment": "Asked for an appointment in the website chat.",
    "handoff": "Asked to talk to a person in the website chat.",
}
NEXT_ACTION = {"demo_request": "Book the demo", "appointment": "Confirm the appointment time", "handoff": "Reply to chat request"}


def lead_summary(payload, questions=()):
    """The lead's request text: what the visitor wants and what the chat covered. At most 1,000 characters."""
    lines = [WHAT[payload["kind"]]]
    if payload.get("preferredTime"):
        lines.append(f"Preferred time: {payload['preferredTime']} (not confirmed yet)")
    if payload.get("businessName"):
        lines.append(f"Business: {payload['businessName']}")
    if r := payload.get("recommendation"):
        use = []
        if r["channels"]:
            use.append(f"uses {', '.join(r['channels'])}")
        if r["calls"] is not None:
            use.append(f"about {r['calls']} call minutes a month")
        if r["chats"] is not None:
            use.append(f"about {r['chats']} chats a month")
        names = " + ".join((plan_by_code(c) or {"name": c})["name"] for c in r["planCodes"])
        lines.append(f"Recommended: {names}{f' ({"; ".join(use)})' if use else ''}")
    if payload.get("told"):
        lines.append(f'Told us: "{payload["told"]}"')
    if payload.get("topics"):
        lines.append(f"Asked about: {', '.join(payload['topics'])}")
    if questions:
        lines.append("Questions: " + " ".join(f'"{q}"' for q in questions))
    if payload.get("locale") == "fr":
        lines.append("Language: French")
    text = "\n".join(lines)
    return f"{text[:997]}..." if len(text) > 1000 else text


class AgentOutbox(Delivery):
    what = "website agent: outbox run"

    def __init__(self, db, notifier=None, lead_mailer=None, now=now_ms):
        super().__init__()
        self.db, self.notifier, self.lead_mailer, self.now = db, notifier, lead_mailer, now

    async def _questions(self, chat_id):
        """The visitor's own questions in the chat (not the contact-detail answers), last 5."""
        rows = await self.db.query(
            """select visitor_text from agent_messages
                where chat_id = $1 and reply->>'by' in ('rule', 'approved', 'ai', 'advisor') and visitor_text like '%?%'
                  and reply->>'kind' not in ('greeting', 'small_talk', 'thanks', 'bye', 'who')
                order by position desc limit 5""", [chat_id])
        return [r["visitor_text"][:150] for r in reversed(rows)]

    async def _make_lead(self, row):
        p, business_id = row["payload"], row["business_id"]
        request = lead_summary(p, await self._questions(row["chat_id"]))
        async with self.db.transaction() as tx:
            made = await tx.query("select id from leads where idempotency_key = $1", [row["id"]])
            lead_id = made[0]["id"] if made else await self._new_or_joined(tx, row["id"], p, business_id, request)
            await tx.query("""update agent_outbox set status = 'delivered', lead_id = $2, attempts = attempts + 1,
                                     last_error = null where id = $1""", [row["id"], lead_id])

    async def _new_or_joined(self, tx, key, p, business_id, request):
        [b] = await tx.query("select tenant_id, time_zone from businesses where id = $1", [business_id])
        due = next_business_day(today_in(b["time_zone"], now_ms()))
        next_action = NEXT_ACTION[p["kind"]]
        email, phone = p.get("email"), p.get("phone")
        await lock_customer(tx, business_id, digits(phone) or email or key)
        known = await same_customer(tx, business_id, [phone], email, name=p.get("name"))
        again = bool(known and known["open"])
        if again:
            lead_id = known["id"]
            # A complaint stays on top; a wish to talk to someone is one more message on a request that stands.
            replaces = p["kind"] != "handoff" and known["next_action"] != DATA["COMPLAINT_NEXT_ACTION"]
            await join_lead(tx, known, p, request, next_action, due, replaces, "wrote again in the website chat")
        else:
            [lead] = await tx.query(
                """insert into leads (business_id, channel, contact_name, contact_email, contact_phone, request,
                                      status, next_action, due_date, idempotency_key)
                   values ($1, 'chat', $2, $3, $4, $5, 'new', $6, $7, $8) returning id""",
                [business_id, p["name"], email, phone, request, next_action, due, key])
            lead_id = lead["id"]
            if known:
                await add_note(tx, lead_id, earlier_lead_note(known))
        await log_activity(tx, "lead.called_again" if again else "lead.created", business_id, tenant_id=b["tenant_id"],
                           entity_type="lead", entity_id=lead_id, channel="chat", source="website_agent", kind=p["kind"],
                           consent=True, plans=(p.get("recommendation") or {}).get("planCodes", []))
        await enqueue_notifications(tx, await staff_of(tx, business_id), "lead.new", lead_id, business_id)
        if self.lead_mailer:
            await self.lead_mailer.enqueue(tx, lead_id, business_id, p["kind"], again)
        return lead_id

    async def _failed(self, row, err):
        attempt, code = row["attempts"] + 1, error_code(err)
        review = attempt >= MAX_ATTEMPTS
        await self.db.query(
            "update agent_outbox set status = $2, attempts = $3, last_error = $4, due_at = $5 where id = $1",
            [row["id"], "review" if review else "pending", attempt, code,
             iso(self.now() + (0 if review else RETRY_DELAYS_MS[attempt - 1]))])
        if review:
            await log_activity(self.db, "agent.request_failed", row["business_id"], entity_type="agent_outbox",
                               entity_id=row["id"], level="error", kind=row["kind"], attempts=attempt, error=code)
        log.warning("website agent: %s not delivered yet (attempt %s, %s)%s", row["kind"], attempt, code,
                    "; waiting for review" if review else "")

    async def _deliver(self):
        rows = await self.db.query(
            """select id, chat_id, business_id, kind, payload, attempts from agent_outbox
                where status = 'pending' and due_at <= $1 order by created_at limit 20""", [iso(self.now())])
        delivered = 0
        for row in rows:
            try:
                await self._make_lead(row)
                delivered += 1
            except Exception as err:
                await self._failed(row, err)
        if delivered:
            for sender in (self.notifier, self.lead_mailer):
                if sender:
                    sender.kick()
        return delivered
