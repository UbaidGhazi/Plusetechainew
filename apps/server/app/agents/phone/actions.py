"""The receptionist's action graph. The AI only asks for an action; this graph decides whether it happens:

    validate ─► decide ─► advise ─► save ─► notify ─► result
       │          │
       └──────────┴─► a plain sentence for the agent to say (missing detail, bad date, team closed)

One customer has one open lead, across calls (call_leads.py); asking again (a new demo time) updates it. A changed time
is checked again like the first one. Nothing about the caller goes to the logs.
"""

import math
import re
from difflib import SequenceMatcher
from typing import TypedDict

from langgraph.graph import END, START, StateGraph

from ...background import error_code, log
from ...hours import closed_then, hours_in_words, hours_or_default, open_state
from ...shared import PLANS, format_cad, plan_by_code
from ...when import DAY_EN, check_spoken_when, names_a_date
from .. import pack
from ..site.advisor import recommend
from .call_leads import PhoneCall, save_call_lead
from .numbers import callback_number
from .receptionist import NAMES, functions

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


def _said(call, role, words):
    """Whether the caller (or the agent) used such words in this call."""
    return any(t["role"] == role and words.search(t["text"]) for t in call.heard)


_PRICE_WORDS = re.compile(r"\b(pric\w*|costs?|how much|fees?|charg\w*|expensive|cheap\w*|afford\w*|budget|rates?|quotes?|pay\w*|dollars?|bucks"
                          r"|discounts?|cents?)\b|\$", re.I)
_OWN_DAY = re.compile(r"\b(today|tonight|tomorrow|next week|this week|any ?(day|time)|whenever|as soon as|earliest)\b", re.I)
_YES = re.compile(r"\b(yes|yeah|yep|sure|ok|okay|right|correct|perfect|works|fine|good|great)\b", re.I)


def _their_day(call, day):
    """Whether the caller named this day, or said yes when the agent proposed it: the AI fills in a day nobody chose."""
    if not call.heard:
        return True
    for before, turn in zip([{"role": "", "text": ""}, *call.heard], call.heard, strict=False):
        said = turn["text"]
        if before["role"] == "agent" and re.search(r"\b(name|spell)\b", before["text"], re.I):
            continue  # "Tobey" is heard as "Sunday": a name, not a day
        if turn["role"] == "caller" and (day.lower() in said.lower() or _OWN_DAY.search(said) or names_a_date(said)
                                         or day.lower() in before["text"].lower() and _YES.search(said)):
            return True
    return False


def _asks(call, what, times=1):
    """True the first times it is asked about: no caller is asked the same thing for ever."""
    asked = call.memory.setdefault("asked", {})
    asked[what] = asked.get(what, 0) + 1
    return asked[what] <= times


def _day_question(call, day):
    if _their_day(call, day) or not _asks(call, "day", 2):
        return None
    return (f"Nothing is saved yet. The caller did not choose {day}. Ask which day suits them; do not propose one. The team is open"
            f" {hours_in_words(hours_or_default(call.hours))}.")


def _when_question(call, when):
    """What to ask about the day and exact time of a consultation, or None."""
    still = "Nothing is saved yet."
    hours = hours_in_words(hours_or_default(call.hours))
    if when["weekday"] is None:
        return (f"{still} Ask what day and time suits them best for the consultation, then call this again. If they really have no"
                " preference, call it again with what they said.") if _asks(call, "when") else None
    day = when["label"].split()[0]
    if when["minutes"] is None and not re.search(r"\bnoon\b", when["label"], re.I) and _asks(call, "time", 2):
        return (f"{still} Ask only what time on {day} suits them, for example \"What time on {day} works for you?\" The team is open {hours}."
                " Then call this again with the day, the time and a.m. or p.m.")
    return None


_AS_IN = dict(zip("ABCDEFGHIJKLMNOPQRSTUVWXYZ", """apple boy cat dog echo fox good hotel ice jazz king lemon mother north orange paper queen
river sun table umbrella van water x-ray yellow zebra""".split(), strict=True))


UNSURE = "hard to hear on this call, please confirm the spelling"


def _name_words(person):
    """Phone lines swap T, C and P: the first letter with a word lets the caller catch it, without spelling the name out again."""
    word = _AS_IN.get(person[0].upper())
    return f"{person}, with {person[0].upper()} as in {word}" if word else person


_ABOUT_NAME = re.compile(r"\b(name|spell\w*|letter|heard|is that right)\b", re.I)


def _spelling(call):
    """(where in the call, the letters) of the last name spelled out; (0, "") when none was."""
    found, asked, said = (0, ""), "", []
    for i, turn in enumerate(call.heard):
        if turn["role"] == "agent":
            asked, said = turn["text"], []
            continue
        said.append(turn["text"])
        if "business" in asked.lower() and "first name" not in asked.lower():
            continue  # that is the business's name
        if _ABOUT_NAME.search(f"{asked} {turn['text']}") and (letters := pack.spelled(" ".join(said))):
            found = (i + 1, letters)
    return found


def _right_name(call, person):
    """The name with the caller's own spelling, which wins over what was heard: the AI does not always use it. Each spelling
    is used once, so that a later correction stays."""
    if not pack.ON:
        return person
    fixes = call.memory.setdefault("name_fixes", {})
    at, letters = _spelling(call)
    words = person.split()
    if words and letters and at > call.memory.get("spelling_used", 0):
        call.memory["spelling_used"] = at
        business = re.sub(r"[^a-z]", "", call.memory.get("known", {}).get("business", "").lower())
        like = [SequenceMatcher(None, w.lower(), letters).ratio() for w in words]
        i = like.index(max(like)) if max(like) >= 0.5 else 0
        if len(letters) == 1:
            words[0] = letters.upper() + words[0][1:]
        # Not the business's name spelled, and a name we know well is not lost to one letter heard wrong.
        elif letters not in business and not (words[i].title() in NAMES and like[i] >= 0.6):
            words[i] = letters.capitalize()
        if (fixed := " ".join(words)) != person:
            fixes.pop(fixed.lower(), None)
            fixes[person.lower()] = fixed
    return fixes.get(person.lower(), person)


_NUMBER = re.compile(r"(?<!\d)(?:\+?1[\s.-]*)?\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}(?!\d)")


def _said_number(call, calling):
    """A number the caller said out loud that is not the one they call from, or None."""
    said = [callback_number(n) for t in call.heard if t["role"] == "caller" for n in _NUMBER.findall(t["text"])]
    return next((n for n in reversed(said) if n and n != calling), None)


def left_so_far(call):
    """What a caller told us on a call that ended before anything was saved: contact details, and lines for the team."""
    known = call.memory.get("known", {}) if pack.ON else {}
    calling = callback_number(call.caller)
    phone = pack.ON and not known.get("own") and (_said_number(call, calling) or known.get("phone"))
    name = _right_name(call, known.get("name") or pack.ON and _spelling(call)[1].capitalize() or "")
    lines = [("Name", call.memory.get("name_unsure") and UNSURE), ("Business", known.get("business")),
             ("Preferred time", call.memory.get("wanted") and f"{call.memory['wanted']} (not confirmed yet)")]
    return {"name": name if len(name) > 1 else None, "phone": phone or call.caller}, "".join(f"\n{k}: {v}" for k, v in lines if pack.ON and v)


def _read_back(call, agreed, **details):
    """What the caller still has to hear and agree to, or None when they have agreed to all of it. details: what -> (value,
    words to say). Each detail is read back once; after a correction only what changed is."""
    before = call.memory.get("read_back") or {}
    fresh = [k for k, (value, _) in details.items() if value and before.get(k) != value]
    call.memory["read_back"] = {**before, **{k: value for k, (value, _) in details.items()}}
    if agreed and not fresh:
        return None
    then = ("Wait for the caller's answer; only after a yes, call this again with caller_agreed true. If they correct something, call this"
            " again with the correction and keep everything else.")
    if not fresh:
        return _say("Nothing is saved yet. The caller has already heard these details: do not read them again. Ask only if you may pass this"
                    f" to the team. {then}")
    said = ", ".join(details[k][1] for k in fresh if details[k][1])
    if len(fresh) < len([v for v, _ in details.values() if v]):
        return _say(f'Nothing is saved yet. Say only what is new, in these words: "Thank you, {said or "I have that"}. Is that right?" Do not'
                    f" repeat the other details. {then}")
    return _say(f'Nothing is saved yet. Read this back once, in these words: "I have {said}. Is that right, and may I pass it to our'
                f' team?" Leave nothing out: "as in" is how they notice a name heard wrong. {then}')


_QUESTIONS = {
    "business_kind": "What kind of business do you run?",
    "business_name": "What is the name of your business?",
    "marketing_now": "How do you bring in new customers today?",
    "outcome": "What result would you like to see first?",
}
_NOT_SAID = re.compile(r"\W*(unknown|not (said|given|known|specified|provided|mentioned|stated|sure).*|n/?a|unspecified|missing)\W*", re.I)


def _remember(args, call):
    """What the caller told about their business, so that a demo or message request never asks for it again."""
    profile = call.memory.setdefault("profile", {})
    for key in _QUESTIONS:
        said = _text(args.get(key), 120)
        if said and not _NOT_SAID.fullmatch(said) and not (key == "business_name" and pack.only_a_kind(said)):
            profile[key] = said
    if profile.get("business_name"):
        call.memory.setdefault("known", {}).setdefault("business", profile["business_name"])
    return profile


def _learn(args, call):
    """What a marketing recommendation is built on: asked one at a time, and each only once. Returns the next question."""
    profile = _remember(args, call)
    return next((q for key, q in _QUESTIONS.items() if key not in profile and _asks(call, key)), None)


def _describe(call, key):
    """How the agent brings up a service: what it is only the first time, so the caller never hears the same words twice."""
    again = key in call.memory.get("services", [])
    call.memory["services"] = [key]
    s = pack.SERVICES[key]
    return (f'Then say in a few new words how {s["name"]} helps with exactly that. They know what it is: do not describe it again.' if again
            else f'Then say how {s["name"]} helps with that; if you have not described it yet: "{s["say"]}"')


def _plan_question(args, call):
    said = [t["text"] for t in call.heard if t["role"] == "caller"]
    if said and pack.asks_what_we_offer(said[-1]):
        known = _remember(args, call).get("business_kind")
        return _say(f'Answer that first: "{pack.all_services_passage()["say"]}"' + ("" if known else " Then ask what kind of business they run."))
    wants_advice = pack.ON and bool(said) and bool(pack.WANTS_ADVICE.search(said[-1]))
    if pack.ON and args.get("goal") in ("more_customers", "both"):
        question = _learn(args, call)
        # Somebody who asks for advice gets it, once we know what kind of business it is for.
        if question and not (wants_advice and call.memory["profile"].get("business_kind")):
            if said and "growthos" in said[-1].lower():  # they asked about it: an answer comes before a question
                about = pack.SERVICES["growth"]["say"].replace("That points to GrowthOS,", "GrowthOS is")
                return _say(f'Answer first: "{about}" Then ask only this: "{question}"')
            return _say(f'Do not recommend anything yet. Ask only this: "{question}" If they already said it, do not ask: call suggest_plan'
                        " again with it. After their answer call suggest_plan again with everything they told you.")
        # Marketing comes first: a front-desk plan alone does not bring customers.
        also = " Then say a phone, website or WhatsApp desk can be added for the enquiries." if args["goal"] == "both" else ""
        return _say(f'First give one or two of these ideas, fitted to their business: {pack.IDEAS["growth"]}'
                    f' {_describe(call, "growth")}{also} Then ask one thing: which matters most, if they have not said, or whether'
                    " they would like a free consultation with our team.")
    if pack.ON:
        _remember(args, call)
    asked = args.get("channels") if isinstance(args.get("channels"), list) else []
    channels = list(dict.fromkeys(c for c in asked if c in ("phone", "website", "whatsapp")))
    service = next((k for t in reversed(said) if (k := pack.service_for(t))), None)
    if service in pack.IDEAS and (wants_advice or not channels):  # they are not after a front-desk plan
        return _say(f'Give one or two of these ideas, fitted to what they told you: {pack.IDEAS[service]}'
                    f' {_describe(call, service)} Then offer a free discovery call.')
    if not channels:
        return _say("Ask where their customers reach them: phone calls, a website, or WhatsApp.")
    return {"data": {"channels": channels, "calls": _count(args.get("monthly_call_minutes")), "chats": _count(args.get("monthly_chats"))}}


def validate(s, now):
    name, args, call = s["name"], s["args"], s["call"]
    if name == "suggest_plan":
        return _plan_question(args, call)
    if name not in ("book_demo", "take_message"):
        return {}
    known = call.memory.setdefault("known", {}) if pack.ON else {}  # said earlier in the call: never asked for twice
    person = _right_name(call, _text(args.get("name"), 80) or known.get("name", ""))
    business = _text(args.get("business_name"), 120)
    if pack.ON and pack.only_a_kind(business):
        business = ""
    business = business or known.get("business", "")
    if pack.ON and not business:  # the AI forgets a name said at the start of the call
        business = next((b for t in call.heard if t["role"] == "caller" and (b := pack.business_said(t["text"]))), "")
    if len(person) < 2 or pack.ON and person.lower() in ("caller", "the caller", "customer", "unknown", "not given"):
        return _say("Ask for the caller's name.")
    odd = pack.ON and (pack.odd_name(person) or person.title() in DAY_EN) and not _said(call, "agent", re.compile(r"\bspell", re.I))
    if odd and call.memory.get("odd_name") != person.lower():
        call.memory["odd_name"] = person.lower()
        return _say(f'Nothing is saved yet. "{person}" does not sound like a name, so it was probably heard wrong. Ask the caller to spell'
                    " their name, letter by letter, and use exactly that.")
    # Asked once only: some businesses do carry their owner's name.
    if person.lower() == business[:80].lower() and not call.memory.get("name_checked"):
        call.memory["name_checked"] = True
        return _say(f'Nothing is saved yet. "{person}" is the business name. Ask who you are speaking with.')
    calling = callback_number(call.caller)
    # The AI often sends both: a number the caller said wins over the one they call from.
    given = pack.ON and callback_number(args.get("phone")) not in (None, calling)
    own = bool(calling) and not given and (args.get("use_calling_number") is True or not args.get("phone") and known.get("own", False))
    phone = calling if own else callback_number(args["phone"]) if args.get("phone") else known.get("phone")
    known.update({k: v for k, v in (("name", person), ("business", business)) if v})  # also when a question comes first
    # A "yes" can answer another question: a number they said is never dropped for the one they call from without asking.
    if pack.ON and own and not known.get("own") and (other := _said_number(call, calling)) and _asks(call, "which number"):
        return _say(f'Nothing is saved yet. The caller also said the number {other}. Ask only: "Should the team call you on {other}, or on the'
                    ' number you are calling from?" Then call this again with phone set to that number, or with use_calling_number true.')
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
    known.update({k: v for k, v in (("phone", phone), ("own", own)) if v or k == "own" and phone})
    # A yes counts only after these details were read back in the call: the AI cannot skip it. Whether the number they call
    # from is right was a question of its own, so it is not said again.
    asked_number = own and _said(call, "agent", re.compile(r"calling from", re.I))
    details = {"name": (person.lower(), _name_words(person)),
               "reach": (phone or email, "" if asked_number else "on the number you are calling from" if own else reach or email)}

    # A caller who had to correct their name twice is not asked again: the team confirms it.
    heard = (call.memory.get("read_back") or {}).get("name")
    if pack.ON and heard and heard != person.lower():
        call.memory["name_changes"] = call.memory.get("name_changes", 0) + 1
        call.memory["read_back"]["name"] = person.lower() if call.memory["name_changes"] > 1 else heard
        call.memory["name_unsure"] = call.memory["name_changes"] > 1
    if call.memory.get("name_unsure"):
        details.pop("name")

    if name == "take_message":
        reason = _text(args.get("reason"), 300)
        if not phone:
            return _say("Ask for the best number to call them back, with the area code.")
        if not reason:
            return _say("Ask what the call is about, in a few words.")
        if pack.ON:
            if ask := _read_back(call, agreed, **details):
                return ask
        elif not agreed:
            return _ask_first(person, reach, reason)
        return {"data": {"kind": "callback", "name": person, "phone": phone, "reason": reason, "businessName": known.get("business"),
                         "preferredTime": call.memory.get("wanted")}}

    if not phone and not email:
        return _say("Ask if the number they are calling from is the best one to reach them on." if calling
                    else "Ask for a phone number so the team can confirm the demo.")
    when = check_spoken_when(_text(args.get("preferred_time"), 120), now, call.time_zone)
    if pack.ON and when["ok"] and when["weekday"] and (ask := _day_question(call, when["label"].split()[0])):
        return _say(ask)
    problem = closed_then(when["weekday"], when["minutes"], call.hours) if when["ok"] else when
    if problem:
        return _say(f"{problem['en']} Ask the caller for another day and time.")
    if pack.ON:
        if ask := _when_question(call, when):
            return _say(ask)
        call.memory["wanted"] = when["label"]  # kept for the team, also when the call ends as a message
    # The AI often knows the business name and leaves it out; reminded once, as some callers have none.
    if not business and not call.memory.get("business_checked"):
        call.memory["business_checked"] = True
        return _say("Nothing is saved yet: business_name is missing. If the caller told you their business name, call this again now"
                    f" with it. If not, ask for it{' once; after their answer call this again, with or without it' if pack.ON else ''}.")
    if pack.ON:
        slot = (when["label"].split(",")[0], when["minutes"])
        spoken = re.sub(r" \d{4}(?=,|$)", "", when["label"], count=1)
        if ask := _read_back(call, agreed, **details, business=(business.lower(), business), when=(slot, spoken)):
            return ask
    elif not agreed:
        # The business name is the detail phone lines garble most, so its letters are read back.
        spelled = f"{business} (say its unusual word, then its letters one by one)" if business else None
        return _ask_first(person, spelled, reach, email, when["label"])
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
    if name == "check_price" and call.heard and not _said(call, "caller", _PRICE_WORDS):
        return _say("The caller has not asked about a price. Do not mention prices, amounts or quotes. Answer what they last said.")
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
        have = " You already have their name: do not ask for it again." if call.memory.get("known", {}).get("name") else ""
        return _say(f"The team is closed now{f' and opens {opens}' if opens else ''}. Offer to take a message so they call back.{have}")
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
    if call.memory.get("name_unsure"):
        lines.append(f"Name: {UNSURE}")
    lines += [f"{label}: {data[key]}" for label, key in (("Business", "businessName"), ("Needs", "needs"), ("Reason", "reason"))
              if data.get(key)]
    lines += [f"{label}: {said}" for label, key in (("Kind of business", "business_kind"), ("Marketing today", "marketing_now"),
                                                    ("Wants first", "outcome")) if (said := call.memory.get("profile", {}).get(key))]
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
            lead = await save_call_lead(tx, call, data["kind"], data, _request_text(data, call), self.lead_mailer)
        log.info("voice: a %s was saved (lead %s)", data["kind"], lead["id"])  # after the commit: "Saved" is never said without it
        return {"lead": lead}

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
