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

from ...background import error_code, log
from ...hours import closed_then, open_state
from ...shared import PLANS, format_cad, plan_by_code
from ...when import check_spoken_when
from .. import pack
from ..site.advisor import recommend
from .call_leads import PhoneCall, save_call_lead
from .numbers import callback_number
from .receptionist import functions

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


def _plan_question(args, call):
    if pack.ON and args.get("goal") in ("more_customers", "both"):
        # Marketing comes first: a front-desk plan alone does not bring customers.
        call.memory["services"] = ["growth"]
        s = pack.SERVICES["growth"]
        also = " Then say a phone, website or WhatsApp desk can be added for the enquiries." if args["goal"] == "both" else ""
        return _say(f'Recommend GrowthOS first: "{s["say"]}"{also} Ask which matters most if they have not said, then offer a free'
                    " consultation with our team.")
    asked = args.get("channels") if isinstance(args.get("channels"), list) else []
    channels = list(dict.fromkeys(c for c in asked if c in ("phone", "website", "whatsapp")))
    if not channels:
        return _say("Ask where their customers reach them: phone calls, a website, or WhatsApp.")
    return {"data": {"channels": channels, "calls": _count(args.get("monthly_call_minutes")), "chats": _count(args.get("monthly_chats"))}}


def validate(s, now):
    name, args, call = s["name"], s["args"], s["call"]
    if name == "suggest_plan":
        return _plan_question(args, call)
    if name not in ("book_demo", "take_message"):
        return {}
    person, business = _text(args.get("name"), 80), _text(args.get("business_name"), 120)
    if len(person) < 2 or pack.ON and person.lower() in ("caller", "the caller", "customer", "unknown", "not given"):
        return _say("Ask for the caller's name.")
    if pack.ON and pack.odd_name(person) and call.memory.get("odd_name") != person.lower():
        call.memory["odd_name"] = person.lower()
        return _say(f'Nothing is saved yet. "{person}" does not sound like a name, so it was probably heard wrong. Ask the caller to spell'
                    " their name, letter by letter, and use exactly that.")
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
    if pack.ON:
        # A yes counts only after this name and this number were read back in the call: the AI cannot skip it.
        details = [person.lower(), phone, email]
        agreed, call.memory["read_back"] = agreed and call.memory.get("read_back") == details, details
    heard = f"the name {person} (say it, then its letters one by one)" if pack.ON else person

    if name == "take_message":
        reason = _text(args.get("reason"), 300)
        if not phone:
            return _say("Ask for the best number to call them back, with the area code.")
        if not reason:
            return _say("Ask what the call is about, in a few words.")
        if not agreed:
            return _ask_first(heard, reach, reason)
        return {"data": {"kind": "callback", "name": person, "phone": phone, "reason": reason}}

    if not phone and not email:
        return _say("Ask if the number they are calling from is the best one to reach them on." if calling
                    else "Ask for a phone number so the team can confirm the demo.")
    when = check_spoken_when(_text(args.get("preferred_time"), 120), now, call.time_zone)
    problem = closed_then(when["weekday"], when["minutes"], call.hours) if when["ok"] else when
    if problem:
        return _say(f"{problem['en']} Ask the caller for another day and time.")
    # What the caller never said, the AI fills in with "as soon as possible" and "restaurant and bar". Each is asked once.
    if pack.ON and when["weekday"] is None and not call.memory.get("when_checked"):
        call.memory["when_checked"] = True
        return _say("Nothing is saved yet. Ask what day and time suits them best for the consultation, then call this again. If they"
                    " really have no preference, call it again with what they said.")
    if pack.ON and pack.only_a_kind(business):
        business = ""
    # The AI often knows the business name and leaves it out; reminded once, as some callers have none.
    if not business and not call.memory.get("business_checked"):
        call.memory["business_checked"] = True
        return _say("Nothing is saved yet: business_name is missing. If the caller told you their business name, call this again now"
                    " with it. If not, ask for it.")
    if not agreed:
        # The business name is the detail phone lines garble most, so its letters are read back.
        spelled = f"{business} (say its unusual word, then its letters one by one)" if business else None
        return _ask_first(heard, spelled, reach, email, when["label"])
    return {"data": {"kind": "demo_request", "name": person, "phone": phone, "email": email or None, "businessName": business,
                     "needs": _text(args.get("needs"), 300), "preferredTime": when["label"]}}


def _price(asked):
    """What the agent may say about a price: only one the owner approved."""
    said = asked.lower()
    plan = next((p for p in PLANS if said and (said in p["name"].lower() or p["name"].lower() in said)), None)
    if not plan or plan.get("comingSoon") or not pack.price_approved(plan):
        return _say(pack.no_quote(plan))
    setup = f", plus a one-time setup of {format_cad(plan['setupCents'])}" if plan.get("setupCents") else ""
    return _say(f"Approved price: the {plan['name']} is {format_cad(plan['monthlyCents'])} a month{setup}, before tax. Included:"
                f" {plan['limitsText']}. Say exactly this, that anything beyond it is confirmed by the team, and ask if it fits what they need.")


def decide(s, now):
    name, call = s["name"], s["call"]
    if name == "end_call":
        return _say("Say a short goodbye.", after="hangup")
    if name == "do_not_contact":
        call.memory["no_contact"] = True
        return _say("Noted: nothing is saved for a follow-up. Tell them we will not call them back about this, thank them and say goodbye."
                    " Do not ask for details and do not sell.")
    if name == "check_price":
        return _price(_text(s["args"].get("product"), 80))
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
    # Asked once before the line is tried; nobody is "connected" until a person has picked up.
    if pack.ON and not call.memory.get("transfer_asked"):
        call.memory["transfer_asked"] = True
        return _say('The caller is not transferred yet. Ask: "I can try to connect you with a person on our team now. Shall I go ahead?"'
                    " Wait for the answer; after a yes, call this again. After a no, offer take_message.")
    # What the staff member hears before the caller is connected (no names or numbers: it is spoken).
    call.memory["transfer_reason"] = re.sub(r"[^\w ,.'?-]|_", "", _text(s["args"].get("reason"), 80)) or None
    if pack.ON:
        return _say('Say: "Thank you. I will try our team now. Please hold; if nobody picks up, I will come back to you." Then stop'
                    " talking. Never say they are connected.", after="transfer")
    return _say('Say: "I\'m transferring you to our team now, one moment please." Then stop talking.', after="transfer")


def advise(s):
    if s["name"] != "suggest_plan":
        return {}
    d = s["data"]
    out = recommend(d["channels"], d["calls"], d["chats"])
    s["call"].memory["recommendation"] = out["recommendation"]  # goes on the demo request if they book one
    spoken = re.sub(r"Request a free demo[^.]*\.", "", out["reply"]["text"], count=1).strip()
    spoken = spoken.replace(pack.GROWTH_ALSO, "").strip()
    if pack.ON and not s["call"].memory.get("growth_offered"):
        s["call"].memory["growth_offered"] = True
        spoken = f"{spoken} Mention once: \"{pack.GROWTH_ALSO}\" If they say no, never raise it again."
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
    if services := call.memory.get("services"):
        lines.append(f"Recommended: {', '.join(pack.SERVICES[k]['name'] for k in services)} (needs a discovery call)")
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
        if name not in {f["name"] for f in functions()}:
            return {"content": "That action is not available. Offer to take a message instead."}
        try:
            out = await self.graph.ainvoke({"name": name, "args": args if isinstance(args, dict) else {}, "call": call})
        except Exception as err:
            if not pack.ON or name not in ("book_demo", "take_message"):
                raise
            log.error("voice: a caller's request was not saved (%s)", error_code(err))
            return {"content": pack.NOT_SAVED}
        about = f"{_text(args.get('reason'), 300)} {_text(args.get('needs'), 300)}" if isinstance(args, dict) else ""
        if out["result"]["content"].startswith("Saved") and pack.service_for(about) == "academy" and not call.memory.get("growth_offered"):
            call.memory["growth_offered"] = True
            return {**out["result"], "content": f'{out["result"]["content"]} Then say once, unless they already heard it or said no to marketing:'
                                                f' "{pack.GROWTH_ALSO}"'}
        return out["result"]
