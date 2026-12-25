"""Staff alerts (spec 11: assigning an owner sends a notification; a new inquiry alerts the staff).

enqueue_notifications() runs inside the transaction that makes the change, so an alert exists exactly when the
change does. The notifier sends pending alerts afterwards and retries failures with a growing delay; failures
and later successes are written to the activity log.

A sender has one method: await send(to, name, kind, lead_ref, business_name).
"""

from .activity import log_activity
from .background import Delivery, error_code, log
from .clock import iso, now_ms

MAX_ATTEMPTS = 3
RETRY_DELAYS_MS = [60_000, 5 * 60_000]  # after the 1st and 2nd failure


class DevSender:
    """No email provider for staff alerts is chosen yet: marks them sent."""

    name = "dev"

    async def send(self, kind, **_):
        log.info("dev notifier: %s alert marked sent (no email provider)", kind)  # no address, name or lead details


async def enqueue_notifications(tx, user_ids, kind, lead_id, business_id):
    """One pending alert per user."""
    ids = list(dict.fromkeys(u for u in user_ids if u))
    if ids:
        await tx.query(
            """insert into notifications (user_id, kind, lead_id, business_id)
               select u, $2, $3, $4 from unnest($1::uuid[]) as u""",
            [ids, kind, lead_id, business_id],
        )
    return len(ids)


async def staff_of(tx, business_id):
    """Active staff of a business: who hears about a new inquiry."""
    rows = await tx.query(
        """select u.id from memberships m join users u on u.id = m.user_id
            where m.business_id = $1 and u.status = 'active' and u.role <> 'admin' and u.notify_email""",
        [business_id],
    )
    return [r["id"] for r in rows]


class Notifier(Delivery):
    what = "notification delivery"

    def __init__(self, db, sender=None, now=now_ms):
        super().__init__()
        self.db, self.sender, self.now = db, sender or DevSender(), now

    async def _deliver(self):
        rows = await self.db.query(
            """select n.id, n.kind, n.channel, n.attempts, n.lead_id, n.business_id, u.email, u.name, l.ref,
                      b.name as business_name, b.tenant_id
                 from notifications n
                 join users u on u.id = n.user_id
                 join leads l on l.id = n.lead_id
                 join businesses b on b.id = n.business_id
                where n.status = 'pending' and n.next_attempt_at <= $1
                order by n.created_at limit 50""",
            [iso(self.now())],
        )
        for n in rows:
            await self._send(n)
        return len(rows)

    async def _send(self, n):
        attempt = n["attempts"] + 1
        about = dict(business_id=n["business_id"], tenant_id=n["tenant_id"], entity_type="lead", entity_id=n["lead_id"],
                     kind=n["kind"], channel=n["channel"], attempt=attempt)
        try:
            await self.sender.send(to=n["email"], name=n["name"], kind=n["kind"], lead_ref=n["ref"],
                                   business_name=n["business_name"])
        except Exception as err:
            again = attempt < MAX_ATTEMPTS
            wait = RETRY_DELAYS_MS[attempt - 1] if again else 0
            await self.db.query(
                "update notifications set status = $2, attempts = $3, last_error = $4, next_attempt_at = $5 where id = $1",
                [n["id"], "pending" if again else "failed", attempt, error_code(err), iso(self.now() + wait)],
            )
            await log_activity(self.db, "notification.failed", level="warning" if again else "error", willRetry=again, **about)
            return
        await self.db.query(
            "update notifications set status = 'sent', attempts = $2, sent_at = $3, last_error = null where id = $1",
            [n["id"], attempt, iso(self.now())],
        )
        if attempt > 1:
            await log_activity(self.db, "notification.retried", delivered=True, **about)
