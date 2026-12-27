"""python -m app: the server, with its settings from the environment (or --env-file ../../.env)."""

import asyncio
import json
import logging
import os
import re
import smtplib
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlsplit

import httpx
import uvicorn

from . import background
from .agents import pack
from .agents.models import models_from_env, summary_model_from_env
from .agents.phone.call import PhoneAgent
from .agents.phone.phones import Telnyx, Twilio
from .agents.transcribe import transcriber_from_env
from .auth.guard import Rate
from .db import migrate, open_db
from .faq_chat import ai_faq_answer, answer_faq
from .lead_emails import LeadMailer, sender_from_env
from .main import Settings, build_app
from .payments import payments_from_env

log = logging.getLogger("deskavo")

MAIL_PREVIEW = Path(__file__).resolve().parents[3] / ".data" / "mail-preview"


def read_env_file(path):
    """As Node's --env-file reads it: of a name given twice the last counts, and the real environment comes before both."""
    found = {}
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        name, sep, value = line.partition("=")
        if not sep or line.lstrip().startswith("#"):
            continue
        value = value.strip()
        quoted = value[:1] in ("'", '"') and value.find(value[0], 1) > 0
        found[name.strip()] = value[1:value.find(value[0], 1)] if quoted else value.partition("#")[0].strip()
    for name, value in found.items():
        os.environ.setdefault(name, value)


def set_up_logs():
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
    for name in ("httpx", "uvicorn.error"):  # they log the addresses they call, and those of visitors
        logging.getLogger(name).setLevel(logging.WARNING)


def phone_from_env(env, http):
    """The phone company; None: only the admin's browser test phone reaches the receptionist."""
    if env.get("TELNYX_API_KEY") or env.get("TELNYX_PUBLIC_KEY"):
        try:
            if not env.get("TELNYX_API_KEY"):
                raise ValueError("TELNYX_API_KEY is not set.")
            return Telnyx(http, env["TELNYX_API_KEY"], env.get("TELNYX_PUBLIC_KEY"), env.get("TELNYX_PHONE_NUMBER"))
        except ValueError as err:
            log.error("%s Telnyx calls stay off.", err)
    if env.get("TWILIO_ACCOUNT_SID") and env.get("TWILIO_AUTH_TOKEN"):
        return Twilio(http, env["TWILIO_ACCOUNT_SID"], env["TWILIO_AUTH_TOKEN"], env.get("TWILIO_PHONE_NUMBER"))
    return None


def phone_agent_from_env(env, http):
    if not env.get("DEEPGRAM_API_KEY"):
        return None
    summary_model = summary_model_from_env(env, http)
    if missing := [name for name, there in (("GEMINI_API_KEY", summary_model), ("VOICE_WEBHOOK_SECRET", env.get("VOICE_WEBHOOK_SECRET")))
                   if not there]:
        log.error("DEEPGRAM_API_KEY is set but not %s: the AI receptionist stays off.", " and ".join(missing))
        return None
    return PhoneAgent(
        secret=env["VOICE_WEBHOOK_SECRET"], deepgram_key=env["DEEPGRAM_API_KEY"], http=http, phone=phone_from_env(env, http),
        public_url=env.get("VOICE_PUBLIC_URL") or "", model=env.get("VOICE_AGENT_MODEL") or None, voice=env.get("VOICE_AGENT_VOICE") or None,
        staff_number=env.get("STAFF_TRANSFER_NUMBER") or None,
        blocked_numbers=tuple(filter(None, (re.sub(r"[^0-9+]", "", n) for n in env.get("VOICE_BLOCKED_NUMBERS", "").split(",")))),
        summary_model=summary_model,
        max_seconds=int(max(2, float(env.get("VOICE_MAX_CALL_MINUTES") or 10)) * 60))


def settings_from_env(env, db, http):
    pack.switch(env.get("AGENT_PACK"))
    production = env.get("NODE_ENV") == "production"
    proxy = env.get("TRUST_PROXY", "")
    app_url = env.get("DASHBOARD_URL") or "http://localhost:5173"
    site_chat, site_embeddings = models_from_env(env, http)
    whatsapp_chat, whatsapp_embeddings = models_from_env(env, http, "WHATSAPP_AGENT_AI", timeout=15)
    mail = sender_from_env(env, MAIL_PREVIEW)
    alerts = env.get("LEAD_ALERT_EMAIL")
    if not mail:
        log.warning("SMTP_USER and SMTP_PASS are not set: no emails are sent.")
    # Higher limits are for tests.
    rates = {name: Rate(int(env[key]), seconds) for name, key, seconds in (
        ("inquiry", "INQUIRY_RATE_LIMIT_MAX", 600), ("auth", "AUTH_RATE_LIMIT_MAX", 900), ("chat", "CHAT_RATE_LIMIT_MAX", 60),
        ("agent", "AGENT_RATE_LIMIT_MAX", 60)) if env.get(key)}
    return Settings(
        db=db,
        trust_proxy=1 if proxy == "true" else int(proxy) if proxy.isdigit() else 0,
        allowed_origins=tuple(o.strip() for o in env.get("APP_ORIGIN", "").split(",") if o.strip()),
        secure_cookies=env["COOKIE_SECURE"] == "true" if env.get("COOKIE_SECURE") else production,
        rates=rates,
        business_id=env["INQUIRY_BUSINESS_ID"],
        site_chat=site_chat, site_embeddings=site_embeddings,
        faq_answer=ai_faq_answer(site_chat) if site_chat else answer_faq,
        whatsapp_chat=whatsapp_chat, whatsapp_embeddings=whatsapp_embeddings,
        whatsapp_secret=env.get("WHATSAPP_WEBHOOK_SECRET") or None,
        voice_events_secret=env.get("VOICE_WEBHOOK_SECRET") or None,
        phone_agent=phone_agent_from_env(env, http),
        transcriber=transcriber_from_env(env, http),
        lead_mailer=LeadMailer(db, mail, alerts, app_url) if mail and alerts else None,
        account_sender=mail, team_email=alerts or None,
        payments=payments_from_env(env, db, http, app_url),
        app_url=app_url,
        skip_codes=env.get("DEV_SKIP_MFA") == "true" and not production,
    )


async def _every(seconds, work, what):
    while True:
        await asyncio.sleep(seconds)
        await background.start(work(), what)


def jobs(state):
    """Retries, and what a restart left waiting. Only one server may run them (PY_API_JOBS=off on the other)."""
    out = [(30, state.notifier.deliver_pending, "alerts"), (30, state.agent_outbox.deliver_pending, "website agent requests"),
           (15 * 60, state.sessions.remove_expired, "session clean-up"), (3600, state.site_agent.store.purge_expired, "chat clean-up")]
    return out + [(30, mailer.deliver_pending, what) for mailer, what in (
        (state.lead_mailer, "lead emails"), (state.plan_mailer, "plan emails")) if mailer]


@asynccontextmanager
async def running(state, on):
    tasks = [asyncio.create_task(_every(*job)) for job in jobs(state)] if on else []
    try:
        yield
    finally:
        for t in tasks:
            t.cancel()
        try:
            async with asyncio.timeout(10):
                await background.settle()
        except TimeoutError:
            log.warning("stopped before all background work was done")


async def serve(env, settings):
    app, phone, with_jobs = build_app(settings), settings.phone_agent, env.get("PY_API_JOBS") != "off"
    log.info("on: %s", json.dumps({
        "website agent": settings.site_chat.name if settings.site_chat else "no AI calls",
        "whatsapp agent": settings.whatsapp_chat.name if settings.whatsapp_chat else "no AI calls",
        "phone agent": phone and (phone.phone.name if phone.phone and phone.public_url else "browser test phone only"),
        "lead emails": bool(settings.lead_mailer), **({"knowledge pack": True} if pack.ON else {}),
        "card payments": ("live" if settings.payments.live else "test") if settings.payments else "off", "jobs": with_jobs}))
    # No access log: it would hold visitors' addresses. Web sockets carry call audio: small, uncompressed frames.
    config = uvicorn.Config(app, host=env.get("API_HOST", "127.0.0.1"), port=int(env.get("PY_API_PORT") or 3002),
                            access_log=False, proxy_headers=False, server_header=False, log_config=None,
                            ws_max_size=64 * 1024, ws_ping_interval=None, ws_per_message_deflate=False,
                            timeout_graceful_shutdown=10)
    async with running(app.state, with_jobs):
        await uvicorn.Server(config).serve()


async def send_test_email(env):
    if missing := [k for k in ("SMTP_USER", "SMTP_PASS", "LEAD_ALERT_EMAIL") if not env.get(k)]:
        sys.exit(f"Not set: {', '.join(missing)}.")
    text = "Emails from Deskavo work. Lead alerts, invitations and password resets are sent the same way."
    try:
        await sender_from_env(env, MAIL_PREVIEW).send(env["LEAD_ALERT_EMAIL"], "Deskavo: test email", text, f"<p>{text}</p>")
    except smtplib.SMTPAuthenticationError:
        sys.exit("Gmail refused the address or the app password. Use a 16-character app password, not the normal one.")
    print("Sent. Look in the inbox of LEAD_ALERT_EMAIL, and in its spam folder.")


async def check_phone_address(url):
    """The phone company calls this address back for the sound of every call: one that does not exist ends them all."""
    host = urlsplit(url).hostname
    try:
        await asyncio.get_running_loop().getaddrinfo(host or "", 443)
    except (OSError, UnicodeError):
        sys.exit(f"VOICE_PUBLIC_URL ({host or 'empty'}) does not exist on the internet: every phone call would fail.")


async def main():
    if "--env-file" in sys.argv:
        read_env_file(sys.argv[sys.argv.index("--env-file") + 1])
    env = os.environ
    set_up_logs()
    if "--test-email" in sys.argv:  # one email to the team's own inbox; no database needed
        return await send_test_email(env)
    if missing := [k for k in ("DATABASE_URL", "INQUIRY_BUSINESS_ID") if not env.get(k)]:
        sys.exit(f"Not set: {', '.join(missing)}.")
    db = await open_db(env["DATABASE_URL"], env.get("DATABASE_CA_FILE") or None)
    try:
        async with httpx.AsyncClient() as http:
            try:
                settings = settings_from_env(env, db, http)
            except ValueError as err:
                sys.exit(str(err))
            if "--check" in sys.argv:  # before an update switches to this version: changes nothing
                await db.query("select 1")
                if env.get("TELNYX_API_KEY") and not (settings.phone_agent and settings.phone_agent.phone):
                    sys.exit("The phone line would be off with these settings.")
                if settings.phone_agent and settings.phone_agent.phone:
                    await check_phone_address(settings.phone_agent.public_url)
                print("The settings and the database are fine.")
                return
            await migrate(db)
            await serve(env, settings)
    finally:
        await db.close()


def run(work):
    # psycopg cannot use Windows' default event loop.
    asyncio.run(work, loop_factory=asyncio.SelectorEventLoop if sys.platform == "win32" else None)


if __name__ == "__main__":
    run(main())
