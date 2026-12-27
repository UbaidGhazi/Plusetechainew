"""Checks the day and time a visitor asks for (demo and appointment requests, chat, WhatsApp, phone).

A request is never booked by an agent; this only stops impossible or unhelpful dates reaching the team:
30 February, month 13, 25 pm, a time that has passed, a date more than a year ahead, or a weekday that
does not match the date.

    check_when(text, now, time_zone) -> {"ok": True, "label"} | {"ok": False, "en", "fr"}

label goes on the lead: the visitor's words, with the date in full when one was given ("Wednesday 30
December 2026, 3 pm"). A date without a year takes the next time that day comes round. 4/5 is read day
first (4 May) unless that cannot be a date. now is milliseconds.
"""

import re
from calendar import monthrange
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

MONTHS = [
    ["january", "jan", "janvier", "janv"],
    ["february", "feb", "février", "fevrier", "févr", "fevr"],
    ["march", "mar", "mars"],
    ["april", "apr", "avril", "avr"],
    ["may", "mai"],
    ["june", "jun", "juin"],
    ["july", "jul", "juillet", "juil"],
    ["august", "aug", "août", "aout"],
    ["september", "sep", "sept", "septembre"],
    ["october", "oct", "octobre"],
    ["november", "nov", "novembre"],
    ["december", "dec", "décembre", "decembre", "déc"],
]
MONTH_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
MONTH_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]
DAY_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
DAY_FR = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"]
WEEKDAY_WORDS = [
    r"\b(?:sun(?:day)?|dimanche)\b",
    r"\b(?:mon(?:day)?|lundi)\b",
    r"\b(?:tue(?:s|sday)?|mardi)\b",
    r"\b(?:wed(?:nesday)?|mercredi)\b",
    r"\b(?:thu(?:r|rs|rsday)?|jeudi)\b",
    r"\b(?:fri(?:day)?|vendredi)\b",
    r"\b(?:sat(?:urday)?|samedi)\b",
]
WEEKDAYS = [re.compile(w, re.I) for w in WEEKDAY_WORDS]

_MONTH = "|".join(sorted((m for names in MONTHS for m in names), key=len, reverse=True))
DAY_MONTH = re.compile(rf"\b(\d{{1,2}})(?:st|nd|rd|th|er)?\s*(?:of\s+)?({_MONTH})\b\.?(?:,?\s*(\d{{4}}))?", re.I)
MONTH_DAY = re.compile(rf"\b({_MONTH})\b\.?\s*(\d{{1,2}})(?:st|nd|rd|th)?\b(?:,?\s*(\d{{4}}))?", re.I)
ISO = re.compile(r"\b(\d{4})-(\d{1,2})-(\d{1,2})\b")
NUMERIC = re.compile(r"\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}|\d{2}))?\b")
CLOCK = re.compile(r"\b(\d{1,2})(?:[:h.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)(?=\W|$)|\b(\d{1,2})[:h](\d{2})\b", re.I)
TODAY = re.compile(r"\b(today|tonight|aujourd'hui|ce soir)\b", re.I)


def days_in_month(year, month):
    return monthrange(year, month)[1]


def local(now, time_zone) -> datetime:
    """now (milliseconds) as the clock on the wall there."""
    return datetime.fromtimestamp(now / 1000, UTC).astimezone(ZoneInfo(time_zone))


def _weekday(d: date) -> int:
    return d.isoweekday() % 7  # Sunday is 0


def _month_number(word):
    return next(i for i, names in enumerate(MONTHS, 1) if word.lower() in names)


def _date_in(text):
    """The (day, month, year or None) the text names, or None."""
    if m := ISO.search(text):
        return int(m[3]), int(m[2]), int(m[1])
    if m := DAY_MONTH.search(text):
        return int(m[1]), _month_number(m[2]), int(m[3]) if m[3] else None
    if m := MONTH_DAY.search(text):
        return int(m[2]), _month_number(m[1]), int(m[3]) if m[3] else None
    if m := NUMERIC.search(CLOCK.sub(" ", text, count=1)):
        a, b = int(m[1]), int(m[2])
        year = None if not m[3] else 2000 + int(m[3]) if len(m[3]) == 2 else int(m[3])
        return (b, a, year) if b > 12 and a <= 12 else (a, b, year)
    return None


def _time_in(text):
    """{"minutes": since midnight, "words"}, {"bad": words} or None."""
    m = CLOCK.search(text)
    if not m:
        return None
    words = m[0].strip()
    if m[3]:
        h, minute = int(m[1]), int(m[2] or 0)
        if not 1 <= h <= 12 or minute > 59:
            return {"bad": words}
        return {"minutes": (h % 12 + (12 if m[3].lower().startswith("p") else 0)) * 60 + minute, "words": words}
    h, minute = int(m[4]), int(m[5])
    return {"bad": words} if h > 23 or minute > 59 else {"minutes": h * 60 + minute, "words": words}


def _fail(en, fr):
    return {"ok": False, "en": en, "fr": fr}


def _passed_today():
    return _fail("That time today has already passed. Please choose a later time or another day.",
                 "Cette heure est déjà passée aujourd’hui. Choisissez une heure plus tard ou un autre jour.")


def _long_en(d):
    return f"{DAY_EN[_weekday(d)]} {d.day} {MONTH_EN[d.month - 1]} {d.year}"


def _long_fr(d):
    return f"{DAY_FR[_weekday(d)]} {d.day} {MONTH_FR[d.month - 1]} {d.year}"


def names_a_date(text):
    return _date_in(text) is not None


def check_when(text, now, time_zone="America/Toronto"):
    words = str(text or "").strip()
    here = local(now, time_zone)
    today, minutes_now = here.date(), here.hour * 60 + here.minute
    time = _time_in(words)
    if time and "bad" in time:
        return _fail(f"There is no {time['bad']} on the clock. Please give a time like 3 pm or 15:00.",
                     f"{time['bad']} n’est pas une heure valide. Indiquez une heure comme 15 h ou 15:00.")

    named_date = _date_in(words)
    if not named_date:
        if time and TODAY.search(words) and time["minutes"] <= minutes_now:
            return _passed_today()
        return {"ok": True, "label": words}

    day, month, year = named_date
    if not 1 <= month <= 12:
        return _fail(f"There is no month {month}. Please give the date like 14 March or 14/03.",
                     f"Il n’y a pas de mois {month}. Indiquez la date comme 14 mars ou 14/03.")
    en, fr = MONTH_EN[month - 1], MONTH_FR[month - 1]
    feb = month == 2
    most = 29 if feb else days_in_month(2025, month)
    if not 1 <= day <= most:
        length = 28 if feb else most
        return _fail(
            f"There is no {day} {en}: {en} has {length} days{' (29 in a leap year)' if feb else ''}. Which day do you mean?",
            f"Il n’y a pas de {day} {fr} : {fr} compte {length} jours{' (29 les années bissextiles)' if feb else ''}."
            " Quel jour voulez-vous dire ?",
        )
    if year is None:
        year = today.year
        if date(year, month, day if day <= days_in_month(year, month) else 1) < today:
            year += 1
    if not 1900 <= year <= 9000:
        return _fail("Please choose a date within the next 12 months.", "Choisissez une date dans les 12 prochains mois.")
    if day > days_in_month(year, month):
        return _fail(
            f"There is no 29 February {year}: {year} is not a leap year, so February has 28 days. Which day do you mean?",
            f"Il n’y a pas de 29 février {year} : {year} n’est pas bissextile, février compte 28 jours. Quel jour voulez-vous dire ?",
        )

    asked = date(year, month, day)
    if asked < today:
        return _fail(f"{_long_en(asked)} has already passed. Please choose a future date.",
                     f"Le {_long_fr(asked)} est déjà passé. Choisissez une date à venir.")
    if asked > today + timedelta(days=366):
        return _fail("Please choose a date within the next 12 months.", "Choisissez une date dans les 12 prochains mois.")
    if asked == today and time and time["minutes"] <= minutes_now:
        return _passed_today()

    actual = _weekday(asked)
    rest = MONTH_DAY.sub(" ", DAY_MONTH.sub(" ", words, count=1), count=1)
    named = next((i for i, w in enumerate(WEEKDAYS) if w.search(rest)), actual)
    if named != actual:
        return _fail(
            f"{day} {en} {year} is a {DAY_EN[actual]}, not a {DAY_EN[named]}."
            f" Which do you mean: {DAY_EN[actual]} {day} {en}, or another {DAY_EN[named]}?",
            f"Le {day} {fr} {year} est un {DAY_FR[actual]}, pas un {DAY_FR[named]}. Lequel voulez-vous dire ?",
        )
    at = f", {time['words']}" if time else ""
    return {"ok": True, "label": f"{_long_en(asked)}{at}", "labelFr": f"{_long_fr(asked)}{at}"}


_DAY_WORDS = re.compile(
    r"\b(day after tomorrow|tomorrow|today|this|next|coming|on|at|in the)\b|" + "|".join(WEEKDAY_WORDS), re.I)


def check_spoken_when(text, now, time_zone="America/Toronto"):
    """check_when for a phone call: "Thursday at 1 pm" and "tomorrow" get their date, so the caller hears both.

    Also weekday ("thu", None when no day was named) and minutes (since midnight, only when am or pm was said
    or the hour is 13 or later).
    """
    words = str(text or "").strip()
    if re.search(r"\byesterday\b", words, re.I):
        return _fail("That day has already passed.", "Ce jour est déjà passé.")
    rest = ""
    if not _date_in(words):
        today = local(now, time_zone).date()
        named = next((i for i, w in enumerate(WEEKDAYS) if w.search(words)), None)
        if re.search(r"\bday after tomorrow\b", words, re.I):
            ahead = 2
        elif re.search(r"\btomorrow\b", words, re.I):
            ahead = 1
        elif TODAY.search(words):
            ahead = 0
        elif named is None:
            return {**check_when(words, now, time_zone), "weekday": None, "minutes": None}
        else:
            ahead = (named - _weekday(today)) % 7 or 7
        d = today + timedelta(days=ahead)
        rest = re.sub(r"[\s,]+", " ", _DAY_WORDS.sub(" ", words)).strip()
        words = f"{d.day} {MONTH_EN[d.month - 1]} {d.year}, {rest}"
    out = check_when(words, now, time_zone)
    if not out["ok"]:
        return out
    time = _time_in(words)
    return {
        **out,
        "label": out["label"] if time or not rest else f"{out['label']}, {rest}",  # "Thursday 24 December 2026, morning"
        "weekday": out["label"][:3].lower(),
        "minutes": time["minutes"] if time and ("m" in time["words"].lower() or time["minutes"] >= 13 * 60) else None,
    }


def today_in(time_zone, now) -> str:
    return local(now, time_zone).date().isoformat()


def next_business_day(day: str) -> str:
    """The next Monday to Friday after a YYYY-MM-DD date (public holidays are not considered)."""
    d = date.fromisoformat(day) + timedelta(days=1)
    while d.weekday() > 4:
        d += timedelta(days=1)
    return d.isoformat()
