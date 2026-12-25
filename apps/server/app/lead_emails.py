"""Emails a new lead's details to one address, LEAD_ALERT_EMAIL (docs/agent.md, Part 7).

- enqueue() runs inside the transaction that makes the lead, so an email job exists exactly when the lead does.
  deliver_pending() sends due jobs afterwards.
- A failure is retried after 1, 5 and 30 minutes; then the job is "failed" and the activity log says so
  (lead_email.failed). The lead itself is never affected.
- The address and the lead's details go only into the email: logs and the database hold ids, kinds and codes.

Senders have one method, await send(to, subject, text, html):
  SmtpSender     Gmail (or any SMTP server) with SMTP_USER and SMTP_PASS (a Gmail app password)
  PreviewSender  local development without SMTP: each email is saved as an .eml file to open and check
"""

import asyncio
import re
import smtplib
import ssl
import uuid
from datetime import UTC, datetime
from email.message import EmailMessage
from email.utils import formatdate, make_msgid
from html import escape
from pathlib import Path

from .activity import log_activity
from .background import Delivery, error_code, log
from .clock import iso, now_ms
from .shared import DATA

MAX_ATTEMPTS = 4
RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000]

BUTTON = "background:#1e1b4b;color:#fff;padding:10px 16px;border-radius:999px;text-decoration:none"
WHAT = {
    "demo_request": "Demo request",
    "appointment": "Appointment request",
    "handoff": "Talk to a person",
    "inquiry": "Demo request (website form)",
    "phone_demo": "Demo request (phone call)",
    "phone_message": "Message (phone call)",
    "phone_callback": "Call back (phone call)",
}


def lead_email(lead, kind, dashboard_url="http://localhost:5173"):
    """The email for one lead: {subject, text, html}."""
    what = "Complaint" if lead["next_action"] == DATA["COMPLAINT_NEXT_ACTION"] else WHAT.get(kind, "New lead")
    link = f"{dashboard_url.rstrip('/')}/admin/leads/{lead['id']}"
    rows = [
        ("Reference", lead["ref"]),
        ("Name", lead["contact_name"]),
        ("Email", lead["contact_email"]),
        ("Phone", lead["contact_phone"]),
        ("Next step", lead["next_action"]),
        ("Due", lead["due_date"] and lead["due_date"].isoformat()),
    ]
    rows = [(k, v) for k, v in rows if v]
    lines = "\n".join(f"{k}: {v}" for k, v in rows)
    cells = "".join(f'<tr><td style="color:#475569">{escape(k)}</td><td><strong>{escape(v)}</strong></td></tr>' for k, v in rows)
    return {
        # A header must stay one line.
        "subject": re.sub(r"[\r\n]+", " ", f"{what}: {lead['contact_name']} ({lead['ref']})").strip(),
        "text": f"{what} for {lead['business_name']}.\n\n{lines}\n\nRequest:\n{lead['request']}\n\nOpen the lead: {link}",
        "html": f"""<!doctype html><html><body style="font-family:Arial,sans-serif;color:#0f172a">
<h2 style="margin:0 0 12px">{escape(what)}</h2>
<table cellpadding="6" style="border-collapse:collapse">{cells}</table>
<p style="color:#475569;margin:16px 0 4px">Request</p>
<p style="white-space:pre-line;margin:0">{escape(lead['request'])}</p>
<p style="margin:20px 0"><a href="{escape(link)}" style="{BUTTON}">Open the lead</a></p>
</body></html>""",
    }


def _message(sender, to, subject, text, html):
    m = EmailMessage()
    m["From"], m["To"], m["Subject"] = sender, to, subject
    m["Date"], m["Message-ID"] = formatdate(), make_msgid(domain="deskavo.ca")
    m.set_content(text)
    m.add_alternative(html, subtype="html")
    return m


class SmtpSender:
    name = "smtp"

    def __init__(self, user, password, host=None, port=None, sender=None):
        self.user, self.password = user, password
        self.host, self.port = host or "smtp.gmail.com", int(port or 465)
        self.sender = sender or f'"Deskavo leads" <{user}>'

    async def send(self, to, subject, text, html):
        await asyncio.to_thread(self._send, _message(self.sender, to, subject, text, html))

    def _send(self, message):
        tls = ssl.create_default_context()
        if self.port == 465:
            server = smtplib.SMTP_SSL(self.host, self.port, timeout=30, context=tls)
        else:
            server = smtplib.SMTP(self.host, self.port, timeout=30)
        with server:
            if self.port != 465:
                server.starttls(context=tls)
            server.login(self.user, self.password)
            server.send_message(message)


class PreviewSender:
    name = "preview"

    def __init__(self, folder):
        self.folder = Path(folder)

    async def send(self, to, subject, text, html):
        message = _message('"Deskavo leads" <leads@deskavo.test>', to, subject, text, html)
        name = f"{datetime.now(UTC):%Y-%m-%dT%H-%M-%S-%f}-{uuid.uuid4().hex[:8]}.eml"
        await asyncio.to_thread(self._save, name, bytes(message))

    def _save(self, name, content):
        self.folder.mkdir(parents=True, exist_ok=True)
        (self.folder / name).write_bytes(content)


def sender_from_env(env, preview_folder):
    """SMTP when SMTP_USER and SMTP_PASS are set, else the local preview; None in production without them."""
    if env.get("SMTP_USER") and env.get("SMTP_PASS"):
        return SmtpSender(env["SMTP_USER"], re.sub(r"\s+", "", env["SMTP_PASS"]), env.get("SMTP_HOST"), env.get("SMTP_PORT"),
                          env.get("LEAD_ALERT_FROM"))
    return None if env.get("NODE_ENV") == "production" else PreviewSender(preview_folder)


class LeadMailer(Delivery):
    """to: the one address that receives the emails."""

    what = "lead email run"

    def __init__(self, db, sender, to, dashboard_url="http://localhost:5173", now=now_ms):
        super().__init__()
        self.db, self.sender, self.to, self.dashboard_url, self.now = db, sender, to, dashboard_url, now

    async def enqueue(self, tx, lead_id, business_id, kind, again=False):
        """again: the customer came back on this lead, so the team is emailed about it once more."""
        twice = """do update set kind = excluded.kind, status = 'pending', attempts = 0, last_error = null,
                                 next_attempt_at = now()""" if again else "do nothing"
        await tx.query(
            f"insert into lead_emails (lead_id, business_id, kind) values ($1, $2, $3) on conflict (lead_id) {twice}",
            [lead_id, business_id, kind],
        )

    async def _deliver(self):
        jobs = await self.db.query(
            """select id, lead_id, business_id, kind, attempts from lead_emails
                where status = 'pending' and next_attempt_at <= $1 order by created_at limit 20""",
            [iso(self.now())],
        )
        return sum([await self._send(job) for job in jobs])

    async def _send(self, job):
        attempt = job["attempts"] + 1
        try:
            [lead] = await self.db.query(
                """select l.id, l.ref, l.contact_name, l.contact_email, l.contact_phone, l.request, l.next_action, l.due_date,
                          b.name as business_name
                     from leads l join businesses b on b.id = l.business_id where l.id = $1""",
                [job["lead_id"]],
            )
            await self.sender.send(to=self.to, **lead_email(lead, job["kind"], self.dashboard_url))
        except Exception as err:
            failed, code = attempt >= MAX_ATTEMPTS, error_code(err)
            wait = 0 if failed else RETRY_DELAYS_MS[attempt - 1]
            await self.db.query(
                "update lead_emails set status = $2, attempts = $3, last_error = $4, next_attempt_at = $5 where id = $1",
                [job["id"], "failed" if failed else "pending", attempt, code, iso(self.now() + wait)],
            )
            if failed:
                await log_activity(self.db, "lead_email.failed", job["business_id"], entity_type="lead", entity_id=job["lead_id"],
                                   level="error", kind=job["kind"], attempts=attempt, error=code)
            log.warning("lead email not sent yet (attempt %s, %s)%s", attempt, code, "; giving up" if failed else "")
            return False
        await self.db.query(
            "update lead_emails set status = 'sent', attempts = $2, sent_at = $3, last_error = null where id = $1",
            [job["id"], attempt, iso(self.now())],
        )
        return True
