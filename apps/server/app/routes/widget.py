"""The chat widget on client websites (spec 10): its files, and the chat itself.

The chat panel is a page in an iframe served from here. Its Content-Security-Policy lists the channel's allowed domains,
so browsers refuse to show it on any other site, and a Referer from another site gets 404. The iframe then calls the API
from our own origin, so the usual Origin rules apply to chat requests.

Sessions and replies are counted here, never in the browser: a new session counts one chat against the monthly limit, and
each reply counts against the ten per session.
"""

import re
from pathlib import Path
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, Field

from ..activity import log_activity, log_once_per_cycle
from ..auth.guard import Caller, guard
from ..background import error_code, log
from ..clock import iso
from ..errors import ApiError
from ..faq_chat import chat_greeting, live_faqs
from ..forms import Id, text
from ..usage import WARN_RATIO, usage_rows

router = APIRouter()
FILES = Path(__file__).resolve().parents[3] / "widget" / "dist"
TYPES = {"js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8", "woff": "font/woff", "woff2": "font/woff2",
         "svg": "image/svg+xml", "png": "image/png"}
ASSET = re.compile(r"[A-Za-z0-9_.-]+\.(js|css|woff2?|svg|png)")
REPLIES_PER_SESSION = 10


def _file(path, media_type, cache, **headers):
    try:
        return Response((FILES / path).read_bytes(), media_type=media_type, headers={"Cache-Control": cache, **headers})
    except OSError:
        raise ApiError(404) from None  # the widget is not built


@router.get("/widget.js")
def loader():
    """For client sites: <script src=".../widget.js" data-site-key="..." async></script>"""
    return _file("widget.js", TYPES["js"], "public, max-age=300", **{"Access-Control-Allow-Origin": "*"})


@router.get("/widget/assets/{name}")
def asset(name: str):
    if not (found := ASSET.fullmatch(name)):
        raise ApiError(404)
    return _file(f"assets/{name}", TYPES[found[1]], "public, max-age=31536000, immutable")


async def _channel(q, site_key, lock=False):
    rows = await q.query(
        f"""select c.id, c.state, c.monthly_limit, c.allowed_domains, b.id as business_id, b.name as business_name,
                   t.status as tenant_status, coalesce(p.allowances, '{{}}') || t.allowances as allowances
              from channels c join businesses b on b.id = c.business_id join tenants t on t.id = b.tenant_id
              left join subscriptions s on s.business_id = b.id
              left join plans p on p.code = s.plan_code and p.version = s.plan_version
             where c.kind = 'web_chat' and c.site_key = $1 {"for update of c" if lock else ""}""", [site_key])
    if not rows:
        raise ApiError(404)
    return {**rows[0], "live": rows[0]["state"] == "on" and rows[0]["tenant_status"] == "active"}


def frame_ancestors(domains):
    """Any port on this computer; elsewhere https, with subdomains."""
    sources = [f"{d}:*" if d == "localhost" or re.fullmatch(r"[0-9.]+", d) else f"https://{d} https://*.{d}" for d in domains]
    return " ".join(sources) or "'none'"


@router.get("/widget/frame")
async def frame(request: Request, siteKey: str = ""):
    channel = await _channel(request.app.state.db, siteKey)
    domains, headers = channel["allowed_domains"], request.headers
    if referer := headers.get("referer"):
        try:
            host = urlsplit(referer).hostname or ""
        except ValueError:
            host = ""
        own = headers.get("x-forwarded-host", headers.get("host", "")).split(":")[0]
        if host != own and not any(host == d or host.endswith(f".{d}") for d in domains):
            raise ApiError(404)
    policy = [f"frame-ancestors {frame_ancestors(domains)}", "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data:", "connect-src 'self'", "base-uri 'none'", "form-action 'none'", "object-src 'none'"]
    return _file("frame.html", "text/html; charset=utf-8", "no-store",
                 **{"Content-Security-Policy": "; ".join(policy), "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer"})


@router.get("/api/widget/config")
async def config(request: Request, _: Annotated[Caller, guard("visitor")], siteKey: str = ""):
    channel = await _channel(request.app.state.db, siteKey)
    name = channel["business_name"]
    return {"businessName": name, "greeting": chat_greeting(name),
            "state": "on" if channel["live"] else "fallback" if channel["state"] == "on" else channel["state"]}


class Message(BaseModel):
    siteKey: Annotated[str, Field(min_length=8, max_length=64)]
    sessionId: Id
    message: text(1, 500, "Type a message.")


def _reply(state, left=0, reply=None):
    """state: ok | handoff (a person should answer) | fallback (the visitor gets the form)."""
    return {"reply": reply, "repliesLeft": left, "state": state}


@router.post("/api/chat")
async def chat(request: Request, body: Message, _: Annotated[Caller, guard("visitor", rate="chat")]):
    state = request.app.state
    db, now = state.db, state.settings.now()
    async with db.transaction() as tx:
        # The lock on the channel makes new sessions queue for the limit.
        channel = await _channel(tx, body.siteKey, lock=True)
        if not channel["live"]:
            return _reply("fallback")
        found = await tx.query("select replies from chat_sessions where channel_id = $1 and id = $2", [channel["id"], body.sessionId])
        if not found and not await _new_session(tx, channel, body.sessionId, now):
            return _reply("fallback")
    replies, business = found[0]["replies"] if found else 0, channel["business_id"]
    if replies >= REPLIES_PER_SESSION:
        return _reply("handoff")

    # Outside the transaction: an answer service may be slow.
    try:
        answer = await state.settings.faq_answer(body.message, await live_faqs(db, business))
    except Exception as err:
        log.warning("chat answer failed (%s)", error_code(err))
        await log_activity(db, "chat.fallback", business, entity_type="channel", entity_id=channel["id"], level="warning",
                           reason="service_failure")
        return _reply("fallback")
    if not answer:
        return _reply("handoff", REPLIES_PER_SESSION - replies)

    async with db.transaction() as tx:
        counted = await tx.query(  # the condition keeps messages sent at once from passing the limit
            "update chat_sessions set replies = replies + 1 where channel_id = $1 and id = $2 and replies < $3 returning replies",
            [channel["id"], body.sessionId, REPLIES_PER_SESSION])
        if not counted:
            return _reply("handoff")
        await tx.query("""insert into usage_events (business_id, channel_kind, kind, quantity, occurred_at, session_id)
                          values ($1, 'web_chat', 'ai_reply', 1, $2, $3)""", [business, iso(now), body.sessionId])
    return _reply("ok", REPLIES_PER_SESSION - counted[0]["replies"], answer)


async def _new_session(tx, channel, session_id, now):
    """Counts a new chat; False when this month's chats are used up."""
    business = channel["business_id"]
    [usage] = await usage_rows(tx, now, [business])
    used, limit = usage["chatSessionsUsed"], usage["chatSessionsLimit"]
    about = {"entity_type": "channel", "entity_id": channel["id"], "level": "warning", "kind": "chat_session", "limit": limit,
             "cycleStart": usage["cycleStart"], "cycleEnd": usage["cycleEnd"]}
    if limit is not None and used >= limit:
        await log_once_per_cycle(tx, "usage.cap_reached", business, used=used, **about)
        return False
    await tx.query("insert into chat_sessions (id, channel_id, business_id) values ($1, $2, $3)", [session_id, channel["id"], business])
    await tx.query(
        """insert into usage_events (business_id, channel_kind, kind, quantity, occurred_at, provider_event_id, session_id)
           values ($1, 'web_chat', 'chat_session', 1, $2, $3, $4)""",
        [business, iso(now), f"chat:{channel['id']}:{session_id}", session_id])
    if limit and used + 1 >= limit * WARN_RATIO:
        await log_once_per_cycle(tx, "usage.warning", business, used=used + 1, **about)
    return True
