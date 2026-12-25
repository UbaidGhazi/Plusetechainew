"""The receptionist's action graph. The AI only asks for an action; this graph decides whether it happens:

    validate ─► decide ─► advise ─► save ─► notify ─► result
       │          │
       └──────────┴─► a plain sentence for the agent to say (missing detail, bad date, team closed)

One customer has one open lead, across calls (call_leads.py); asking again (a new demo time) updates it. A changed time
is checked again like the first one. Nothing about the caller goes to the logs.
"""

import math
import re
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

from ...hours import closed_then, open_state
from ...shared import plan_by_code
from ...when import check_spoken_when
from ..site.advisor import recommend
from .call_leads import PhoneCall, save_call_lead
from .numbers import callback_number
from .receptionist import RECEPTIONIST_FUNCTIONS

NAMES = {f["name"] for f in RECEPTIONIST_FUNCTIONS}
EMAIL = re.compile(r"[^\s@]+@[^\s@]+\.[^\s@]{2,}")


class State(TypedDict, total=False):
    name: str
    args: dict
    call: PhoneCall
    data: dict
    result: dict  # content, and after: "hangup" | "transfer"
    lead: dict


def _say(content, **more):
    return {"result": {"content": content, **more}}


def _text(value, most):
    return value.strip()[:most] if isinstance(value, str) else ""


def _count(value):
    try:
        n = float(value)
    except (TypeError, ValueError):
        return None
    return math.floor(n + 0.5) if math.isfinite(n) and n >= 0 else None


def _ask_first(*details):
    """Nothing about a caller is saved until they have heard it back and agreed (the AI reports their yes)."""
    return _say(f"Nothing is saved yet. Read this back in one sentence: {', '.join(d for d in details if d)}. Ask if it is right and if"
                " you may pass it to the team. Wait for the caller's answer; only after a yes, call this again with caller_agreed true.")


def _plan_question(args):
    asked = args.get("channels") if isinstance(args.get("channels"), list) else []
    channels = list(dict.fromkeys(c for c in asked if c in ("phone", "website", "whatsapp")))
    if not channels:
        return _say("Ask where their customers reach them: phone calls, a website, or WhatsApp.")
    return {"data": {"channels": channels, "calls": _count(args.get("monthly_call_minutes")), "chats": _count(args.get("monthly_chats"))}}


def validate(s, now):
    name, args, call = s["name"], s["args"], s["call"]
    if name == "suggest_plan":
        return _plan_question(args)
    if name not in ("book_demo", "take_message"):
        return {}
    person, business = _text(args.get("name"), 80), _text(args.get("business_name"), 120)
    if len(person) < 2:
        return _say("Ask for the caller's name.")
    # Asked once only: some businesses do carry their owner's name.
    if person.lower() == business[:80].lower() and not call.memory.get("name_checked"):
        call.memory["name_checked"] = True
        return _say(f'Nothing is saved yet. "{person}" is the business name. Ask who you are speaking with.')
    calling = callback_number(call.caller)
    own = bool(calling) and args.get("use_calling_number") is True
    phone = calling if own else callback_number(args["phone"]) if args.get("phone") else None
    if args.get("phone") and not phone:
        return _say("That phone number does not look complete. Ask for it again, with the area code.")
    said = _text(args.get("email"), 200).lower()
    email = said if EMAIL.fullmatch(said) else ""
    # Spelling an address over the phone goes wrong easily: a number is enough, so it is not asked twice.
    if said and not email and not phone:
        instead = "ask if the team can reach them on the number they are calling from" if calling else "ask for a phone number instead"
        return _say(f"That email address did not come through right. Do not ask for it again: {instead}.")
    reach = "the number they are calling from" if own else phone
    agreed = args.get("caller_agreed") is True

    if name == "take_message":
        reason = _text(args.get("reason"), 300)
        if not phone:
            return _say("Ask for the best number to call them back, with the area code.")
        if not reason:
            return _say("Ask what the call is about, in a few words.")
        if not agreed:
            return _ask_first(person, reach, reason)
        return {"data": {"kind": "callback", "name": person, "phone": phone, "reason": reason}}

    if not phone and not email:
        return _say("Ask if the number they are calling from is the best one to reach them on." if calling
                    else "Ask for a phone number so the team can confirm the demo.")
    when = check_spoken_when(_text(args.get("preferred_time"), 120), now, call.time_zone)
    problem = closed_then(when["weekday"], when["minutes"], call.hours) if when["ok"] else when
    if problem:
        return _say(f"{problem['en']} Ask the caller for another day and time.")
    # The AI often knows the business name and leaves it out; reminded once, as some callers have none.
    if not business and not call.memory.get("business_checked"):
        call.memory["business_checked"] = True
        return _say("Nothing is saved yet: business_name is missing. If the caller told you their business name, call this again now"
                    " with it. If not, ask for it.")
    if not agreed:
        # The business name is the detail phone lines garble most, so its letters are read back.
        spelled = f"{business} (say its unusual word, then its letters one by one)" if business else None
        return _ask_first(person, spelled, reach, email, when["label"])
    return {"data": {"kind": "demo_request", "name": person, "phone": phone, "email": email or None, "businessName": business,
                     "needs": _text(args.get("needs"), 300), "preferredTime": when["label"]}}


def decide(s, now):
    name, call = s["name"], s["call"]
    if name == "end_call":
        return _say("Say a short goodbye.", after="hangup")
    if name not in ("check_hours", "transfer_to_human"):
        return {}
    state = open_state(call.hours, call.time_zone, now)
    opens = state.get("nextOpen")
    if name == "check_hours":
        if state["open"]:
            return _say(f"The team is open now, until {state['closesAt']}.")
        return _say(f"The team is closed now{f'; it opens {opens}' if opens else ''}.")
    if not state["open"]:
        return _say(f"The team is closed now{f' and opens {opens}' if opens else ''}. Offer to take a message so they call back.")
    if call.test:
        return _say("This is a browser test call, so it cannot be transferred. Tell the caller the team will call them back, and"
                    " offer to take a message.")
    if not call.can_transfer:
        return _say("Transfers are not set up yet. Offer to take a message so the team calls back.")
    # What the staff member hears before the caller is connected (no names or numbers: it is spoken).
    call.memory["transfer_reason"] = re.sub(r"[^\w ,.'?-]|_", "", _text(s["args"].get("reason"), 80)) or None
    return _say('Say: "I\'m transferring you to our team now, one moment please." Then stop talking.', after="transfer")


def advise(s):
    if s["name"] != "suggest_plan":
        return {}
    d = s["data"]
    out = recommend(d["channels"], d["calls"], d["chats"])
    s["call"].memory["recommendation"] = out["recommendation"]  # goes on the demo request if they book one
    spoken = re.sub(r"Request a free demo[^.]*\.", "", out["reply"]["text"], count=1).strip()
    return _say(f"{spoken} Then offer to book a free demo.")


def _request_text(data, call):
    lines = ["Requested a demo on a phone call with the AI receptionist." if data["kind"] == "demo_request"
             else "Left a message with the AI receptionist on a phone call."]
    if data.get("preferredTime"):
        lines.append(f"Preferred time: {data['preferredTime']} (not confirmed yet)")
    lines += [f"{label}: {data[key]}" for label, key in (("Business", "businessName"), ("Needs", "needs"), ("Reason", "reason"))
              if data.get(key)]
    if r := call.memory.get("recommendation"):
        plans = " + ".join(plan_by_code(c)["name"] for c in r["planCodes"])
        lines.append(f"Recommended: {plans} (uses {', '.join(r['channels'])})")
    if call.test:
        lines.append("Browser test call.")
    return "\n".join(lines)[:1000]


class Actions:
    def __init__(self, db, notifier, lead_mailer, now):
        self.db, self.notifier, self.lead_mailer = db, notifier, lead_mailer
        graph = StateGraph(State)
        graph.add_node("validate", lambda s: validate(s, now()))
        graph.add_node("decide", lambda s: decide(s, now()))
        graph.add_node("advise", advise)
        graph.add_node("save", self._save)
        graph.add_node("notify", self._notify)
        graph.add_edge(START, "validate")
        for step, following in (("validate", "decide"), ("decide", "advise"), ("advise", "save")):
            graph.add_conditional_edges(step, lambda s, n=following: END if s.get("result") else n, [END, following])
        graph.add_edge("save", "notify")
        graph.add_edge("notify", END)
        self.graph = graph.compile()

    async def _save(self, s):
        data, call = s["data"], s["call"]
        async with self.db.transaction() as tx:
            return {"lead": await save_call_lead(tx, call, data["kind"], data, _request_text(data, call), self.lead_mailer)}

    async def _notify(self, s):
        data, new = s["data"], s["lead"]["created"] or s["lead"]["again"]
        if new and self.notifier:
            self.notifier.kick()
        said = "Saved. Tell the caller the team will call them back."
        if data["kind"] == "demo_request":
            said = (f"Saved. Tell the caller their demo request for {data['preferredTime']} is with the team, who will confirm the time"
                    " with them. Do not say it is booked.")
        # A customer we already know hears the same words as a new one.
        return _say(said if new else f"Updated. {said}")

    async def run(self, name, args, call):
        """Runs one function call through the graph; unknown names get a plain refusal."""
        if name not in NAMES:
            return {"content": "That action is not available. Offer to take a message instead."}
        out = await self.graph.ainvoke({"name": name, "args": args if isinstance(args, dict) else {}, "call": call})
        return out["result"]
