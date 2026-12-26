"""The emails after a visitor paid for a plan (/signup): a confirmation to the customer with everything they sent us, and an
alert to the team. enqueue() runs inside the transaction that notes the payment (payments.py), so the emails exist exactly
when the payment does; a failure is tried again after 1, 5 and 30 minutes, as for lead emails.

Addresses and details go only into the emails: logs and the database hold ids, kinds and codes.
"""

import re
from html import escape

from .activity import log_activity
from .background import Delivery, error_code, log
from .clock import iso, now_ms
from .lead_emails import BUTTON, MAX_ATTEMPTS, RETRY_DELAYS_MS
from .shared import format_cad, plan_by_code
from .when import DAY_EN, MONTH_EN, local

ANSWER_TIME = "within 24 business hours"
TEST_NOTE = "This was a test payment: no money was taken."


async def enqueue(tx, request_id, amount_cents, test):
    await tx.query(
        """insert into plan_request_emails (plan_request_id, kind, amount_cents, test)
           select $1, unnest(array['customer', 'team']), $2, $3 on conflict do nothing""", [request_id, amount_cents, test])


def _when(at, time_zone):
    t = local(at.timestamp() * 1000, time_zone)
    return (f"{DAY_EN[t.isoweekday() % 7]}, {MONTH_EN[t.month - 1]} {t.day}, {t.year}, {t.hour % 12 or 12}:{t.minute:02d}"
            f" {'a.m.' if t.hour < 12 else 'p.m.'}")


def _rows(r):
    plan = plan_by_code(r["plan_code"]) or {"name": r["plan_code"], "monthlyCents": None}
    rows = [
        ("Reference number", r["ref"]),
        ("Name", r["contact_name"]),
        ("Business", r["business_name"]),
        ("Email", r["contact_email"]),
        ("Phone", r["contact_phone"]),
        ("Plan", plan["name"]),
        ("Monthly price", plan["monthlyCents"] and f"{format_cad(plan['monthlyCents'])}, before tax"),
        ("Paid today", r["amount_cents"] is not None and f"C${r['amount_cents'] / 100:,.2f}"),
        ("Date", _when(r["paid_at"], r["time_zone"])),
        ("Your note", r["note"]),
    ]
    return plan["name"], [(k, v) for k, v in rows if v]


def _email(subject, opening, rows, closing, button=None):
    cells = "".join(f'<tr><td style="color:#475569;padding:7px 18px 7px 0;vertical-align:top">{escape(k)}</td>'
                    f'<td style="padding:7px 0"><strong>{escape(v)}</strong></td></tr>' for k, v in rows)

    def paragraphs(lines):
        return "".join(f'<p style="margin:0 0 12px;white-space:pre-line">{escape(line)}</p>' for line in lines)

    link = f'<p style="margin:20px 0"><a href="{escape(button[1])}" style="{BUTTON}">{escape(button[0])}</a></p>' if button else ""
    return {
        # A header must stay one line.
        "subject": re.sub(r"[\r\n]+", " ", subject).strip(),
        "text": "\n\n".join([*opening, "\n".join(f"{k}: {v}" for k, v in rows), *closing, *([f"{button[0]}: {button[1]}"] if button else [])]),
        "html": f"""<!doctype html><html><body style="font-family:Arial,sans-serif;color:#0f172a;max-width:560px;line-height:1.5">
<p style="font-size:20px;font-weight:bold;color:#141342;margin:0 0 18px">Deskavo</p>
{paragraphs(opening)}
<table style="border-collapse:collapse;border-top:1px solid #e4e7ef;border-bottom:1px solid #e4e7ef;margin:18px 0;width:100%">{cells}</table>
{paragraphs(closing)}{link}
</body></html>""",
    }


def customer_email(r):
    plan, rows = _rows(r)
    return _email(
        f"Your Deskavo payment and request {r['ref']}",
        [f"Dear {r['contact_name']},",
         f"Thank you for choosing Deskavo. We have received your payment for the {plan} plan, and your details are below.",
         *([TEST_NOTE] if r["test"] else [])],
        rows,
        [f"A member of our team will contact you {ANSWER_TIME} to set up your account. You do not need to do anything until then.",
         f"If something above is not right, or you have a question, reply to this email and mention {r['ref']}.",
         "Kind regards,\nThe Deskavo team\nhttps://deskavo.ca"])


def team_email(r, dashboard_url):
    plan, rows = _rows(r)
    return _email(
        f"{'TEST: ' if r['test'] else ''}Plan paid: {r['business_name']} ({r['ref']})",
        [f"{r['business_name']} paid for the {plan} plan. We promised to contact them {ANSWER_TIME}.", *([TEST_NOTE] if r["test"] else [])],
        rows, [], ("Open approvals", f"{dashboard_url.rstrip('/')}/admin/approvals"))


class PlanMailer(Delivery):
    """team: the address that gets the alert, or None."""

    what = "plan email run"

    def __init__(self, db, sender, team, dashboard_url="http://localhost:5173", now=now_ms):
        super().__init__()
        self.db, self.sender, self.team, self.dashboard_url, self.now = db, sender, team, dashboard_url, now

    async def _deliver(self):
        jobs = await self.db.query(
            """select e.plan_request_id, e.kind, e.amount_cents, e.test, e.attempts, r.ref, r.contact_name, r.contact_email, r.contact_phone,
                      r.business_name, r.plan_code, r.time_zone, r.note, r.paid_at
                 from plan_request_emails e join plan_requests r on r.id = e.plan_request_id
                where e.status = 'pending' and (e.attempts = 0 or e.next_attempt_at <= $1) and ($2 or e.kind = 'customer')
                order by e.created_at, e.kind limit 20""", [iso(self.now()), bool(self.team)])
        return sum([await self._send(job) for job in jobs])

    async def _send(self, job):
        attempt, key = job["attempts"] + 1, [job["plan_request_id"], job["kind"]]
        try:
            if job["kind"] == "customer":
                await self.sender.send(to=job["contact_email"], **customer_email(job))
            else:
                await self.sender.send(to=self.team, **team_email(job, self.dashboard_url))
        except Exception as err:
            failed, code = attempt >= MAX_ATTEMPTS, error_code(err)
            wait = 0 if failed else RETRY_DELAYS_MS[attempt - 1]
            await self.db.query(
                """update plan_request_emails set status = $3, attempts = $4, last_error = $5, next_attempt_at = $6
                    where plan_request_id = $1 and kind = $2""",
                [*key, "failed" if failed else "pending", attempt, code, iso(self.now() + wait)])
            if failed:
                await log_activity(self.db, "plan_email.failed", entity_type="plan_request", entity_id=job["plan_request_id"], level="error",
                                   kind=job["kind"], ref=job["ref"], error=code)
            log.warning("plan email not sent yet (%s, attempt %s, %s)%s", job["kind"], attempt, code, "; giving up" if failed else "")
            return False
        await self.db.query(
            """update plan_request_emails set status = 'sent', attempts = $3, sent_at = $4, last_error = null
                where plan_request_id = $1 and kind = $2""", [*key, attempt, iso(self.now())])
        return True
