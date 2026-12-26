"""The app factory. Tests pass their own database, clock and stand-ins for outside services."""

import json
from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any, Callable

from fastapi import APIRouter, FastAPI
from fastapi.encoders import ENCODERS_BY_TYPE
from fastapi.responses import JSONResponse

from .agents.models import LocalEmbeddings
from .agents.phone.call import PhoneAgent, Receptionist
from .agents.site.agent import SiteAgent
from .agents.site.knowledge import Knowledge
from .agents.site.outbox import AgentOutbox
from .agents.whatsapp.agent import WhatsAppAgent
from .agents.whatsapp.knowledge import FaqKnowledge
from .agents.whatsapp.service import SiteDesk, WhatsApp
from .auth.account_emails import AccountMailer
from .auth.guard import Caller, Rate, RateLimiter, check_routes, clear_cookie, guard
from .auth.passwords import PasswordLinks, SignIn
from .auth.sessions import Sessions
from .clock import iso, now_ms
from .errors import error_body, register_error_handlers
from .faq_chat import answer_faq
from .keypad_line import KeypadLine
from .notifications import Notifier
from .plan_emails import PlanMailer
from .routes import (
    account,
    admin_accounts,
    admin_agents,
    admin_panel,
    admin_users,
    agent_chat,
    auth,
    business,
    inquiries,
    keypad_line,
    leads,
    payments,
    plan_requests,
    voice_agent,
    whatsapp,
    widget,
)


@dataclass
class Settings:
    db: Any = None
    now: Callable[[], int] = now_ms
    trust_proxy: int = 0  # how many proxies of ours stand in front
    allowed_origins: tuple = ()
    secure_cookies: bool = False
    rates: dict = field(default_factory=dict)
    business_id: str | None = None  # Deskavo's own business: gets the website's requests, and its agents' leads
    site_chat: Any = None  # chat model of the website agent; None: approved text only, no AI calls
    site_embeddings: Any = field(default_factory=LocalEmbeddings)
    whatsapp_secret: str | None = None  # signs the WhatsApp gateway's events; they get 503 without it
    whatsapp_chat: Any = None
    whatsapp_embeddings: Any = field(default_factory=LocalEmbeddings)
    phone_agent: PhoneAgent | None = None  # None: the AI receptionist is off
    voice_events_secret: str | None = None  # signs the shared phone line's events; they get 503 without it
    faq_answer: Callable = answer_faq  # answers the chat widget and the shared phone line
    transcriber: Any = None  # writes down voice messages
    notification_sender: Any = None
    lead_mailer: Any = None
    account_sender: Any = None  # sends invitations, password resets and payment confirmations (lead_emails.SmtpSender or PreviewSender)
    team_email: str | None = None  # gets the alert when a plan is paid
    payments: Any = None  # payments.Payments; None: no card payments, invoices by hand
    app_url: str = "http://localhost:5173"  # the website, for links in emails
    demo_sign_in: tuple | None = None  # (password, authenticator secret) for people without their own; local development only
    skip_codes: bool = False  # no code step at this computer; local development only


# Dates in JavaScript's format, as the website expects them, and numbers from the database as text, as before.
ENCODERS_BY_TYPE.update({datetime: iso, date: iso, Decimal: str})


def _json_default(v):
    if isinstance(v, (datetime, date)):
        return iso(v)
    if isinstance(v, Decimal):
        return str(v)
    raise TypeError(type(v).__name__)


class Json(JSONResponse):
    """For answers a route builds itself: the same dates and numbers as above."""

    def render(self, content) -> bytes:
        return json.dumps(content, default=_json_default, ensure_ascii=False, separators=(",", ":")).encode()


class LimitBody:
    """Stops reading a body past the largest size any route takes (guard checks each route's own size)."""

    def __init__(self, app, max_bytes=8 * 1024 * 1024):
        self.app, self.max_bytes = app, max_bytes

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        length = dict(scope["headers"]).get(b"content-length", b"")
        if length.isdigit() and int(length) > self.max_bytes:
            return await JSONResponse(error_body(413), 413)(scope, receive, send)
        seen = 0

        async def limited():
            nonlocal seen
            message = await receive()
            seen += len(message.get("body", b""))
            # Cut off: the rest never reaches memory, and the route sees a visitor who left.
            return {"type": "http.disconnect"} if seen > self.max_bytes else message

        await self.app(scope, limited, send)


base = APIRouter()


@base.get("/api/health")
async def health(caller: Annotated[Caller, guard("visitor")]):
    return Json({"status": "ok"})


def build_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, default_response_class=Json)
    app.add_middleware(LimitBody)
    app.state.settings = settings
    app.state.db = settings.db
    app.state.trust_proxy = settings.trust_proxy
    app.state.allowed_origins = settings.allowed_origins
    app.state.limiter = RateLimiter(settings.now)
    app.state.rates = {"agent": Rate(30, 60), "events": Rate(600, 60), "voice": Rate(120, 60), "auth": Rate(10, 900),
                       "inquiry": Rate(5, 600), "chat": Rate(30, 60), **settings.rates}
    app.state.sessions = Sessions(settings.db, settings.now)
    state = app.state
    state.sign_in = SignIn(settings.db, settings.now, settings.demo_sign_in, settings.skip_codes)
    state.password_links = PasswordLinks(settings.db, settings.now)
    state.account_mailer = AccountMailer(settings.db, state.password_links, settings.account_sender, settings.app_url)
    state.rates.setdefault("agent_heavy", Rate(min(10, state.rates["agent"].max), state.rates["agent"].seconds))
    state.notifier = Notifier(settings.db, settings.notification_sender, settings.now)
    state.lead_mailer = settings.lead_mailer
    state.payments = settings.payments
    state.plan_mailer = None
    if settings.payments and settings.account_sender:
        state.plan_mailer = settings.payments.plan_mailer = PlanMailer(settings.db, settings.account_sender, settings.team_email,
                                                                       settings.app_url, settings.now)
    state.knowledge = Knowledge(settings.db, settings.site_embeddings)
    state.agent_outbox = AgentOutbox(settings.db, state.notifier, state.lead_mailer, settings.now)
    register_error_handlers(app, lambda response, name: clear_cookie(response, name, settings.secure_cookies))
    state.site_agent = None
    state.keypad_line = KeypadLine(settings.db, state.notifier, settings.faq_answer, settings.now)
    for routes in (auth, account, leads, inquiries, business, plan_requests, admin_accounts, admin_panel, admin_users, admin_agents, widget,
                   keypad_line, payments):
        app.include_router(routes.router)
    app.include_router(base)
    if settings.business_id:
        state.site_agent = SiteAgent(settings.db, state.knowledge, settings.business_id, settings.site_chat, state.agent_outbox,
                                     settings.transcriber, now=settings.now)
        app.include_router(agent_chat.router)
        app.include_router(admin_agents.site_agent)
    state.whatsapp = WhatsApp(
        settings.db, WhatsAppAgent(FaqKnowledge(settings.whatsapp_embeddings), settings.whatsapp_chat), state.notifier,
        settings.transcriber, SiteDesk(state.site_agent) if state.site_agent else None, settings.now)
    app.include_router(whatsapp.router)
    state.receptionist = None
    if settings.phone_agent and settings.business_id:
        state.receptionist = Receptionist(settings.db, state.knowledge, settings.business_id, settings.phone_agent, state.notifier,
                                          state.lead_mailer, settings.now)
    app.include_router(voice_agent.router)
    check_routes(app)
    return app
