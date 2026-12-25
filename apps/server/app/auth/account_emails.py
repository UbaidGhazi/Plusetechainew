"""Invitation and password-reset emails. Each holds a one-time link to /set-password, the only way a password is
set, so a password never travels by email. Addresses and links are never logged."""

from html import escape
from urllib.parse import quote

from ..background import error_code, log
from .passwords import LINK_HOURS

ROLE_WORDS = {
    "owner": "manage your business on Deskavo: your leads, calls, chats and plan",
    "business_staff": "follow up the leads for your business on Deskavo",
    "lead_staff": "work Deskavo’s own leads",
    "admin": "run the Deskavo admin panel",
}
BUTTON = "background:#266DF0;color:#fff;padding:11px 18px;border-radius:999px;text-decoration:none"


def _email(subject, title, lines, link, button, footer):
    paragraphs = "".join(f'<p style="margin:0 0 10px">{escape(line)}</p>' for line in lines)
    return {
        "subject": subject,
        "text": "\n".join([title, "", *lines, "", f"{button}: {link}", "", footer]),
        "html": f"""<!doctype html><html><body style="font-family:Arial,sans-serif;color:#0f172a;max-width:560px">
<h2 style="margin:0 0 12px;color:#141342">{escape(title)}</h2>
{paragraphs}
<p style="margin:20px 0"><a href="{escape(link)}" style="{BUTTON}">{escape(button)}</a></p>
<p style="color:#475569;font-size:13px">{escape(footer)}</p>
</body></html>""",
    }


def invite_email(name, role, business_name, link):
    return _email(
        f"Your Deskavo account for {business_name}" if business_name else "Your Deskavo account",
        f"Welcome to Deskavo, {name}",
        [f"An account has been made for you to {ROLE_WORDS[role]}.",
         "Choose your password with the button below. You then sign in with this email address and that password."],
        link, "Set your password",
        f"The link works once and expires in {LINK_HOURS['invite']} hours. If it has expired, ask Deskavo to send a new one.")


def reset_email(name, link):
    return _email(
        "Reset your Deskavo password",
        "Reset your password",
        [f"Hi {name}, someone asked to reset the password for your Deskavo account.",
         "If it was you, choose a new password with the button below."],
        link, "Choose a new password",
        "The link works once and expires in 1 hour. If you did not ask for this, ignore this email: your password stays the same.")


class AccountMailer:
    """sender: lead_emails.SmtpSender or PreviewSender (local files), or None."""

    def __init__(self, db, links, sender, app_url="http://localhost:5173"):
        self.db, self.links, self.sender, self.app_url = db, links, sender, app_url.rstrip("/")

    async def invite(self, user_id):
        """Sends the invitation: "sent", "preview" (saved as a local file) or "not_sent". An admin can send it again."""
        rows = await self.db.query(
            """select u.id, u.email, u.name, u.role, t.name as business from users u left join tenants t on t.id = u.tenant_id
                where u.id = $1 and u.status = 'active'""", [user_id])
        if not rows or not await self._send(rows[0], "invite", lambda u, link: invite_email(u["name"], u["role"], u["business"], link)):
            return "not_sent"
        return "sent" if self.sender.name == "smtp" else "preview"

    async def reset(self, email):
        """The visitor gets the same answer whether or not the address has an account."""
        rows = await self.db.query("select id, email, name from users where email = $1 and status = 'active'", [email])
        if rows:
            await self._send(rows[0], "reset", lambda u, link: reset_email(u["name"], link))

    async def _send(self, user, purpose, message):
        if not self.sender:
            log.warning("account email not sent (%s): no email sender is set up", purpose)
            return False
        token = await self.links.issue(user["id"], purpose)
        try:
            await self.sender.send(to=user["email"], **message(user, f"{self.app_url}/set-password?token={quote(token)}"))
            return True
        except Exception as err:
            log.warning("account email failed (%s): %s", purpose, error_code(err))
            return False
