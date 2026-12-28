"""After the call: every real call ends in the dashboard.

    find ─► summarize ─► save

- The call made a demo request or a message: a short summary goes on that lead.
- The caller talked but left no details: a "Call back" lead on the caller's number.
- The caller hung up before saying anything: a "Missed call" lead on the caller's number.
A caller who already has an open lead gets no second one: the call goes on that lead (call_leads.py). Browser test calls
with no lead leave no lead. Every call gets one row in receptionist_calls (when, how long, how it ended, the summary) for
the admin's calls list. The transcript is used here and then dropped. Leads are emailed to LEAD_ALERT_EMAIL now, so the
email has the summary.
"""

import re
from typing import TypedDict

from langgraph.graph import END, START, StateGraph
from pydantic import BaseModel, Field

from ...background import error_code, log
from ...clock import iso
from ...customer_leads import add_note
from .. import pack
from .actions import left_so_far
from .call_leads import PhoneCall, leads_of_call, save_call_lead

MAX_REQUEST = 1000
SYSTEM_PROMPT = "You summarize a phone call between a caller and the AI receptionist of Deskavo (an AI front desk product). Write a factual summary in at most two short sentences: who called, what they wanted, what happens next. A demo is only ever requested: never write that it was agreed, booked or scheduled. When a saved request is given, use its names, day and date, not the ones in the transcript. No invented details, and no phone numbers or email addresses. nextStep: the team's next action in a few words."  # noqa: E501


class Summary(BaseModel):
    summary: str = Field(max_length=400)
    nextStep: str = Field(max_length=120)


class State(TypedDict, total=False):
    call: PhoneCall
    transcript: list
    leads: list
    summary: str
    reason: str  # why the call ended (the bridge's reason)
    ended_at: int


def _spoke(transcript):
    return any(t["role"] == "caller" for t in transcript)


# The bridge's reasons for a call that broke (agent_hung_up is a normal goodbye, not one of them).
_FAILED = re.compile("agent_error|agent_unreachable|agent_closed|stream_error|connection_lost")


def _outcome(call, reason, leads, spoke):
    """How the call ended, for the calls list."""
    if reason == "transferred":
        return "transferred"
    if any(lead["kind"] == "demo_request" for lead in leads):
        return "demo_request"
    if leads:
        return "callback"
    if _FAILED.match(reason):
        return "failed"
    if call.test:
        return "test"
    return "no_details" if spoke else "missed"


class AfterCall:
    """model: writes the summary (agents/models.py); None: no summary."""

    def __init__(self, db, model, notifier, lead_mailer):
        self.db, self.model, self.notifier, self.lead_mailer = db, model, notifier, lead_mailer
        graph = StateGraph(State)
        graph.add_node("find", self._find)
        graph.add_node("summarize", self._summarize)
        graph.add_node("save", self._save)
        for a, b in ((START, "find"), ("find", "summarize"), ("summarize", "save"), ("save", END)):
            graph.add_edge(a, b)
        self.graph = graph.compile()

    async def run(self, call, transcript, reason, ended_at):
        await self.graph.ainvoke({"call": call, "transcript": transcript, "reason": reason, "ended_at": ended_at})

    async def _find(self, s):
        # One entry per lead: a message and a demo request in one call are on the same lead.
        leads = {}
        for lead in await leads_of_call(self.db, s["call"]):
            if lead["id"] not in leads or lead["kind"] == "demo_request":
                leads[lead["id"]] = lead
        return {"leads": list(leads.values())}

    async def _summarize(self, s):
        s = {**s, "transcript": [{**t, "text": pack.redact(t["text"])} for t in s["transcript"]]}
        if not _spoke(s["transcript"]):
            return {"summary": "The caller did not say anything."}
        if self.model:
            saved = "\n".join(lead["request"] for lead in s["leads"])
            try:
                out = await self.model.generate(SYSTEM_PROMPT, {"savedRequest": saved or None, "transcript": s["transcript"][-40:]},
                                                Summary, max_output_tokens=300)
                return {"summary": out.summary}
            except Exception as err:
                log.warning("voice: call summary was not written (%s)", error_code(err))
        # Callers are told no transcript is kept, so their words are not stored instead.
        return {"summary": "Not available for this call."}

    async def _save(self, s):
        call, leads, reason = s["call"], s["leads"], s["reason"]
        spoke, line = _spoke(s["transcript"]), f"\nCall summary: {s['summary']}"
        for lead in leads:
            if lead["in_note"]:
                await add_note(self.db, lead["id"], line.strip())
            else:
                await self.db.query("update leads set request = $2 where id = $1", [lead["id"], f"{lead['request']}{line}"[:MAX_REQUEST]])
        lead_id = next((x["id"] for x in sorted(leads, key=lambda x: x["kind"] != "demo_request")), None)
        # Said to the agent, or only in the caller's own words.
        no_contact = call.memory.get("no_contact") or any(
            t["role"] == "caller" and pack.asks_no_contact(t["text"]) for t in s["transcript"])
        for lead in leads if no_contact else ():
            await add_note(self.db, lead["id"], "The caller asked not to be contacted. Check before calling them.")
        # A real caller who left no details still gets a call back, unless a person already took the call.
        if not no_contact and not leads and not call.test and call.caller and reason != "transferred":
            contact, told = left_so_far(call)
            began = "Called the AI receptionist and hung up before the request was complete." if contact["name"] or told else \
                "Called the AI receptionist and did not leave details."
            request = (f"{began}{told}{line}" if spoke
                       else "Missed call: hung up before speaking to the AI receptionist.")
            async with self.db.transaction() as tx:
                made = await save_call_lead(tx, call, "no_details" if spoke else "missed", contact,
                                            request[:MAX_REQUEST], self.lead_mailer)
            lead_id = made["id"]

        # One row per call. After an unanswered transfer the caller is back on the same call: update it.
        seconds = max(0, int((s["ended_at"] - call.started_at) / 1000 + 0.5))
        await self.db.query(
            """insert into receptionist_calls (business_id, call_sid, caller_phone, test, started_at, ended_at, duration_seconds, outcome,
                                               end_reason, summary, lead_id, voice)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
               on conflict (call_sid) do update set ended_at = excluded.ended_at,
                 duration_seconds = greatest(0, extract(epoch from excluded.ended_at - receptionist_calls.started_at))::int,
                 outcome = case when excluded.outcome in ('demo_request', 'callback')
                                  or receptionist_calls.outcome in ('missed', 'no_details', 'test', 'failed', 'transferred')
                                then excluded.outcome else receptionist_calls.outcome end,
                 end_reason = excluded.end_reason, summary = coalesce(excluded.summary, receptionist_calls.summary),
                 lead_id = coalesce(excluded.lead_id, receptionist_calls.lead_id)""",
            [call.business_id, call.call_sid[:64], call.caller[:20] if call.caller else None, call.test, iso(call.started_at),
             iso(s["ended_at"]), seconds, _outcome(call, reason, leads, spoke), reason[:60], s["summary"][:600] if spoke else None,
             lead_id, call.voice])
        for queue in (self.notifier, self.lead_mailer):
            if queue:
                queue.kick()
        return {}
