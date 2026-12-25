"""Admin: the Agents page, a new client's go-live steps, and Deskavo's own website agent: its knowledge, what it did, and
requests to send again (docs/agent.md)."""

import asyncio
from typing import Annotated

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from ..activity import log_activity
from ..agents.site.insights import agent_insights
from ..agents.site.knowledge import KnowledgeError, custom_answers, deskavo_items
from ..clock import iso
from ..errors import ApiError
from ..forms import Id, Strict, text
from ..shared import PLANS, plan_by_code
from .admin_accounts import Admin

router = APIRouter()
site_agent = APIRouter()  # only where this server runs Deskavo's own agent

# An estimate: Deepgram for every minute, plus the phone company on real calls.
USD_PER_MINUTE = {"deepgram": 0.075, "phone": 0.0085}
MONTH = "date_trunc('month', $1::timestamptz)"
AGENTS = [
    {"key": "website", "name": "Website Lead Desk", "detail": "/admin/agent", "plan": {"web_chat", "form"},
     "leads": ["chat", "web_form"], "usage": ["web_chat", "form"], "busy": "select business_id from agent_chats where last_seen_at >= $5",
     "extra": f'select count(*)::int as "chatsThisMonth" from agent_chats where created_at >= {MONTH}'},
    {"key": "whatsapp", "name": "WhatsApp Lead Desk", "detail": "/admin/whatsapp", "plan": {"saved_replies"},
     "leads": ["whatsapp"], "usage": ["whatsapp"], "busy": "select business_id from wa_conversations where last_message_at >= $5",
     "extra": f'select count(*)::int as "conversationsThisMonth" from wa_conversations where started_at >= {MONTH}'},
    {"key": "voice", "name": "AI Receptionist", "detail": "/admin/voice", "plan": {"voice"},
     "leads": ["phone"], "usage": ["voice"], "busy": "select business_id from receptionist_calls where started_at >= $5",
     "extra": f"""select count(*)::int as "callsThisMonth", coalesce(sum(ceil(duration_seconds / 60.0)), 0)::int as "minutesThisMonth",
                         coalesce(sum(ceil(duration_seconds / 60.0)) filter (where not test), 0)::int as phone
                    from receptionist_calls where started_at >= {MONTH}"""},
]


@router.get("/api/admin/agents")
async def agents(request: Request, _: Admin):
    """Per agent: businesses with it on their plan, how many used it in the last 7 days, this month's usage and leads."""
    now = request.app.state.settings.now()
    reads = []
    for a in AGENTS:
        reads.append((
            f"""select
                  (select count(*) from subscriptions s join tenants t on t.id = s.tenant_id
                    where s.plan_code = any($2) and t.status = 'active')::int as businesses,
                  (select count(*) from leads where channel = any($3) and created_at >= {MONTH})::int as "leadsThisMonth",
                  (select coalesce(sum(quantity), 0) from usage_events
                    where channel_kind = any($4) and occurred_at >= {MONTH})::float as "usageThisMonth",
                  (select count(distinct x.business_id) from (
                     select business_id from leads where channel = any($3) and created_at >= $5
                     union select business_id from usage_events where channel_kind = any($4) and occurred_at >= $5
                     union {a["busy"]}) x)::int as "activeLast7Days" """,
            [iso(now), [p["code"] for p in PLANS if a["plan"] & set(p["agents"])], a["leads"], a["usage"], iso(now - 7 * 86_400_000)]))
        reads.append((a["extra"], [iso(now)]))
    rows = await request.app.state.db.together(reads)
    out = [{"key": a["key"], "name": a["name"], "detail": a["detail"], **rows[2 * i][0], **rows[2 * i + 1][0]} for i, a in enumerate(AGENTS)]
    voice = out[-1]
    voice["estimatedCostUsd"] = round(
        voice["minutesThisMonth"] * USD_PER_MINUTE["deepgram"] + voice.pop("phone") * USD_PER_MINUTE["phone"] + 1e-9, 2)
    return {"agents": out}


@router.get("/api/admin/tenants/{tenant_id}/go-live")
async def go_live(request: Request, tenant_id: Id, _: Admin):
    """The steps to take a new client live, each worked out from the account's data. The channel steps follow the plan."""
    ours = "join businesses b on b.id = x.business_id where b.tenant_id = t.id"
    rows = await request.app.state.db.query(
        f"""select t.status, t.plan_code,
                   exists (select 1 from users u where u.tenant_id = t.id and u.role = 'owner') as invited,
                   exists (select 1 from users u join auth_sessions s on s.user_id = u.id
                            where u.tenant_id = t.id and u.role = 'owner') as signed_in,
                   exists (select 1 from faq_sets x {ours}) as answers,
                   exists (select 1 from chat_sessions x {ours}) as chat,
                   exists (select 1 from channels x {ours} and x.kind = 'voice' and x.phone_number is not null and x.state = 'on') as phone,
                   exists (select 1 from channels x {ours} and x.kind = 'whatsapp' and x.link_status = 'connected') as whatsapp,
                   exists (select 1 from leads x {ours}) as lead
              from tenants t where t.id = $1""", [tenant_id])
    if not rows:
        raise ApiError(404)
    [t] = rows
    on_plan = set((plan_by_code(t["plan_code"]) or {"agents": []})["agents"])
    steps = [
        ("account", "Account added with its plan, rate and setup fee", True, None),
        ("owner_invited", "Owner invited", t["invited"], "Dashboard access tab: add the owner."),
        ("owner_signed_in", "Owner signed in", t["signed_in"], "Ask the owner to open their invitation email."),
        ("setup", "Setup finished and approved", t["status"] != "onboarding", "The owner finishes Setup; approve it under Approvals."),
        ("answers", "Answers approved", t["answers"], "Approve their FAQs so the agent can use them."),
        on_plan & {"web_chat", "form"} and ("widget", "Chat widget on their website (first chat received)", t["chat"],
                                            "Send them the widget code from their Chat widget screen."),
        "voice" in on_plan and ("phone", "Phone line set up and on", t["phone"], "Channels tab: add the number and switch the line on."),
        "saved_replies" in on_plan and ("whatsapp", "WhatsApp number linked", t["whatsapp"],
                                        "Channels tab: add the WhatsApp number, then link it."),
        ("first_lead", "First lead received (a test lead counts)", t["lead"], "Send a test chat, call or message and check it reaches Leads."),
        ("active", "Account active", t["status"] == "active", "Activate it once the steps above are done."),
    ]
    steps = [{"key": s[0], "label": s[1], "done": s[2], **({"hint": s[3]} if s[3] else {})} for s in steps if s]
    return {"steps": steps, "done": sum(s["done"] for s in steps), "total": len(steps)}


# ---------- Deskavo's own website agent ----------

def _refused(err: KnowledgeError):
    return ApiError({"not_found": 404, "not_draft": 409}.get(err.code, 422), message=str(err))


@site_agent.get("/api/admin/agent/knowledge")
async def knowledge(request: Request, _: Admin):
    known, business = request.app.state.knowledge, request.app.state.settings.business_id
    versions = await known.versions(business)

    async def newest(status):
        version = next((v for v in versions if v["status"] == status), None)
        if not version:
            return None
        items = await known.passages(business, version["version"])
        return {**version, "items": items, "answers": custom_answers(items)}  # answers: the admin-added ones, to edit

    return {"businessId": business, "versions": versions, "live": await newest("published"), "draft": await newest("draft")}


class ExtraAnswer(BaseModel):
    question: text(3, 300)
    answer: text(3, 2000)
    url: text(1, 300, "Use a page on this site, starting with /", pattern=r"/[A-Za-z0-9/_#?=&.-]*") | None = None


class Draft(Strict):
    extra: Annotated[list[ExtraAnswer], Field(max_length=100)] = []


@site_agent.post("/api/admin/agent/knowledge/drafts", status_code=201)
async def draft(request: Request, body: Draft, caller: Admin):
    """A new draft from the site's own facts, plus the extra approved answers."""
    state = request.app.state
    try:
        return await state.knowledge.draft(state.settings.business_id, deskavo_items([a.model_dump() for a in body.extra]), caller.user["id"])
    except KnowledgeError as err:
        raise _refused(err) from None


@site_agent.post("/api/admin/agent/knowledge/{version}/publish")
async def publish(request: Request, version: Annotated[int, Field(ge=1, le=2**31 - 1)], caller: Admin):
    try:
        return await request.app.state.knowledge.publish(request.app.state.settings.business_id, version, caller.user["id"])
    except KnowledgeError as err:
        raise _refused(err) from None


@site_agent.get("/api/admin/agent/insights")
async def insights(request: Request, _: Admin, days: str = "30"):
    state = request.app.state
    known, business = state.knowledge, state.settings.business_id
    found, live = await asyncio.gather(agent_insights(state.db, business, 7 if days == "7" else 30, state.settings.now()),
                                       known.published(business))
    # Each passage the agent answered from, by its title in the live version.
    titles = {p["source"]: p["title"] for p in await known.passages(business, live["version"])} if live else {}
    return {**found, "businessId": business, "topics": [{**t, "title": titles.get(t["source"], t["source"])} for t in found["topics"]]}


@site_agent.post("/api/admin/agent/requests/{request_id}/retry")
async def retry(request: Request, request_id: Id, caller: Admin):
    state = request.app.state
    business = state.settings.business_id
    async with state.db.transaction() as tx:
        rows = await tx.query(
            """update agent_outbox set status = 'pending', attempts = 0, due_at = $3, last_error = null
                where id = $1 and business_id = $2 and status = 'review' returning kind""", [request_id, business, iso(state.settings.now())])
        if not rows:
            raise ApiError(404)
        await log_activity(tx, "agent.request_retried", business, actor_id=caller.user["id"], entity_type="agent_outbox",
                           entity_id=request_id, kind=rows[0]["kind"])
    state.agent_outbox.kick()
    return {"id": request_id, "status": "pending"}


@site_agent.get("/api/admin/agent/search")
async def search(request: Request, _: Admin, q: str = ""):
    if not (q := q.strip()[:300]):
        raise ApiError(422, fieldErrors={"q": ["Type a question to search for."]})
    return {"results": await request.app.state.knowledge.search(request.app.state.settings.business_id, q)}
