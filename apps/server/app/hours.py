"""The team's hours, for all three of Deskavo's agents (phone, website chat, WhatsApp)."""

import re

from .when import DAY_EN, DAY_FR, local

DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]
WEEK = [*DAYS[1:], "sun"]  # as people read it: from Monday
NAME_EN = dict(zip(DAYS, DAY_EN, strict=True))
NAME_FR = dict(zip(DAYS, DAY_FR, strict=True))

# The team's hours when the business has none set.
DEFAULT_HOURS = {d: {"open": "09:00", "close": "18:00"} for d in WEEK[:5]}


def hours_or_default(hours):
    return hours or DEFAULT_HOURS


def _minutes(hhmm):
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def _clock(hhmm):
    h, m = map(int, hhmm.split(":"))
    return f"{h % 12 or 12}{f':{m:02d}' if m else ''} {'am' if h < 12 else 'pm'}"


def _clock_fr(hhmm):
    h, m = hhmm.split(":")
    return f"{int(h)} h{'' if m == '00' else f' {m}'}"


def _groups(hours, words):
    """Days in a row with the same hours: [first day, last day, "9 am to 5 pm"]."""
    out = []
    for i, day in enumerate(WEEK):
        h = (hours or {}).get(day)
        if not h:
            continue
        text = words(h)
        if out and out[-1][2] == text and out[-1][1] == WEEK[i - 1]:
            out[-1][1] = day
        else:
            out.append([day, day, text])
    return out


def hours_in_words(hours):
    """"Monday to Friday, 9 am to 5 pm", or None."""
    groups = _groups(hours, lambda h: f"{_clock(h['open'])} to {_clock(h['close'])}")
    return "; ".join(f"{NAME_EN[a]}{f' to {NAME_EN[b]}' if b != a else ''}, {text}" for a, b, text in groups) or None


def hours_in_french(hours):
    groups = _groups(hours, lambda h: f"{_clock_fr(h['open'])} à {_clock_fr(h['close'])}")
    return " ; ".join(f"{NAME_FR[a]}{f' à {NAME_FR[b]}' if b != a else ''}, {text}" for a, b, text in groups)


def open_state(hours, time_zone, now):
    """Whether the team is open now, and when it next opens ("tomorrow at 9 am", "Monday at 9 am")."""
    h = hours_or_default(hours)
    here = local(now, time_zone)
    start, minutes = here.isoweekday() % 7, here.hour * 60 + here.minute
    today = h.get(DAYS[start])
    if today and _minutes(today["open"]) <= minutes < _minutes(today["close"]):
        return {"open": True, "closesAt": _clock(today["close"])}
    if today and minutes < _minutes(today["open"]):
        return {"open": False, "nextOpen": f"today at {_clock(today['open'])}"}
    for i in range(1, 8):
        d = DAYS[(start + i) % 7]
        if h.get(d):
            return {"open": False, "nextOpen": f"{'tomorrow' if i == 1 else NAME_EN[d]} at {_clock(h[d]['open'])}"}
    return {"open": False, "nextOpen": None}


def closed_then(weekday, minutes, hours):
    """Why the team cannot do a demo then ({en, fr}), or None. weekday and minutes: check_spoken_when (when.py)."""
    h = hours_or_default(hours)
    day = h.get(weekday)
    if not weekday or (day and (minutes is None or _minutes(day["open"]) <= minutes < _minutes(day["close"]))):
        return None
    return {"en": f"The team is closed then. It is open {hours_in_words(h)}.",
            "fr": f"L’équipe est fermée à ce moment-là. Elle est ouverte : {hours_in_french(h)}."}


# "What are your hours?", "Are you open now?". Not "Can it answer calls after hours?", which is about the product.
HOURS_QUESTION = re.compile(
    r"\b(what|which|when)\b.{0,20}\b(your|team|office|opening|business)\b.{0,15}\bhours\b"
    r"|^\W*(your |the )?(opening|office|business|team) hours\W*$"
    r"|\bare you (guys |still |currently )?(open|closed)\b"
    r"|\bis (the |your )?(team|office|anyone|someone) (open|closed|available|there|around)\b"
    r"|\bwhen (do|are) you (open|close|closed|available)\b|\bwhat time do you (open|close)\b"
    r"|\b(heures? d'ouverture|vos (horaires|heures)|[êe]tes-vous ouverts?|quand (ouvrez|fermez)-vous)", re.I)
_ABOUT_THE_PRODUCT = re.compile(r"\b(after|outside|during|open source|en dehors)\b", re.I)


def asks_hours(text):
    t = re.sub("[’‘]", "'", text)
    return bool(HOURS_QUESTION.search(t)) and not _ABOUT_THE_PRODUCT.search(t)


def hours_answer(hours, time_zone, now):
    h = hours_or_default(hours)
    s = open_state(h, time_zone, now)
    zone = time_zone.split("/")[-1].replace("_", " ")
    if s["open"]:
        state = f"open now, until {s['closesAt']}"
    else:
        state = f"closed right now{f' and opens {s["nextOpen"]}' if s['nextOpen'] else ''}"
    return {
        "en": f"The Deskavo team is {state}. Our hours are {hours_in_words(h)} ({zone} time). You can leave a request here at any time.",
        "fr": f"L’équipe Deskavo est {'ouverte' if s['open'] else 'fermée'} en ce moment. Nos heures : {hours_in_french(h)}"
              f" (heure de {zone}). Vous pouvez laisser une demande ici à tout moment.",
    }
