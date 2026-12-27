"""Demo requests, appointments and "talk to a person" in the chat (docs/agent.md, step 5). The agent asks, one at
a time: name, an email or phone number, for an appointment (and a demo on WhatsApp) the day and time that suit the
visitor, the business name (optional), then consent. Only after a clear yes is the request put in the outbox
(outbox.py), which makes the lead. A no, or "cancel", drops the details from the chat state.

    start_contact(kind, locale)            {"reply", "contact"}; kind: demo_request | appointment | handoff
    continue_contact(text, contact, ...)   {"reply", "contact", "request"?}, or None when the message is a question
                                           instead of an answer (the contact is dropped)

contact (saved with the chat): {kind, step: name | reach | when | business | consent, name, email, phone,
preferredTime, businessName}

An appointment is a request: the preferred time goes on the lead, and the team confirms it. The chat never says a
time is booked. The day and time are checked against the calendar (when.py) and the team's hours (hours.py).
"""

import re

from ...clock import now_ms
from ...forms import clean_email, clean_phone
from ...hours import closed_then
from ...when import check_spoken_when, check_when
from .. import pack

_EMAIL = re.compile(r"[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+")
_PHONE = re.compile(r"\+?\d[\d().\s-]{6,18}\d")
_YES = re.compile(r"\s*(yes|yeah|yep|sure|ok(ay)?|of course|please do|i agree|agreed|oui|d'accord|bien sûr|j'accepte)\b", re.I)
_NO = re.compile(r"\s*(no|nope|no thanks|don't|do not|non|pas question)\b", re.I)
_CANCEL = re.compile(r"\b(cancel|stop|never ?mind|forget it|not now|annuler|laisse tomber|pas maintenant)\b", re.I)
_SKIP = re.compile(r"\s*(skip|none|n/?a|no business|-|passer|aucune?)\s*[.!]?\s*", re.I)
_TIME_WORDS = re.compile(
    r"\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b"
    r"|\b(today|tomorrow|tonight|morning|afternoon|evening|noon|week|weekend|weekday|asap|anytime|any ?time|whenever|flexible"
    r"|soon|am|pm|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|aujourd'hui|demain|matin|après-midi|soir|semaine"
    r"|n'importe quand)\b|\d", re.I)
_MY_NAME_IS = re.compile(r"^(my name is|i am|i'm|it's|this is|je m'appelle|je suis|c'est)\s+", re.I)


def _t(locale, en, fr):
    return fr if locale == "fr" else en


def _reply(kind, text):
    return {"kind": kind, "text": text, "action": None, "link": None, "sources": [], "by": "contact"}


def contact_question(locale, en, fr):
    return _reply("contact_question", _t(locale, en, fr))


def _asks(text):
    return text.rstrip().endswith("?")


def is_yes(text):
    """A "yes" to the reply before, which offered a demo."""
    return bool(_YES.match(text)) and len(text.strip()) <= 40


def _closed_on(text, now, time_zone, hours):
    """Why the team cannot do that day and time ({en, fr}), or None."""
    if re.search(r"\bweek-?ends?\b|\bfins? de semaine\b", text, re.I):
        return closed_then("sat", None, hours) and closed_then("sun", None, hours)
    # The French words for a day or hour as check_spoken_when reads them: "demain 15 h" -> "tomorrow 15:00".
    text = re.sub("après-demain", "day after tomorrow", text, flags=re.I)
    text = re.sub(r"\bdemain\b", "tomorrow", text, flags=re.I)
    text = re.sub(r"\b(\d{1,2})\s*h\s*(\d{2})?(?![^\W\d_])", lambda m: f"{m[1]}:{m[2] or '00'}", text, flags=re.I)
    spoken = check_spoken_when(text, now, time_zone)
    return closed_then(spoken["weekday"], spoken["minutes"], hours) if spoken["ok"] else spoken


def start_contact(kind, locale="en", ask_when=False, closed=""):
    """ask_when: also ask the day and time for a demo (WhatsApp). closed: said when a person is asked for outside
    the team's hours."""
    reply = {
        "handoff": (f"Of course. {closed}A person from the team will get back to you. What is your name?",
                    f"Bien sûr. {closed}Une personne de l’équipe vous répondra. Quel est votre nom ?"),
        "appointment": ("Happy to set up an appointment with the team. What is your name?",
                        "Avec plaisir, organisons un rendez-vous avec l’équipe. Quel est votre nom ?"),
        "demo_request": ("Great, let’s set up a free 30-minute demo. What is your name?",
                         "Parfait, organisons une démo gratuite de 30 minutes. Quel est votre nom ?"),
    }[kind]
    return {"reply": contact_question(locale, *reply), "contact": {"kind": kind, "step": "name", **({"askWhen": True} if ask_when else {})}}


def keep_known(started, texts, locale, now, time_zone, hours):
    """What the visitor already said is kept and not asked again: the day and time in the message that asked for the demo or
    appointment (texts[-1]), and the business name in any message."""
    c = started["contact"]
    c["businessName"] = next((b for t in reversed(texts) if (b := pack.business_said(t))), None)
    when = check_spoken_when(texts[-1], now, time_zone)
    if c["kind"] == "handoff" or not when["ok"] or when["weekday"] is None or when["minutes"] is None \
            or closed_then(when["weekday"], when["minutes"], hours):
        return started
    time = c["preferredTime"] = when.get("labelFr", when["label"]) if locale == "fr" else when["label"]
    return {**started, "reply": contact_question(locale, f"Great, I have noted {time}. The team will confirm it with you. What is your name?",
                                                 f"Parfait, j’ai noté : {time}. L’équipe vous le confirmera. Quel est votre nom ?")}


def _cancelled(locale):
    return {"contact": None, "reply": _reply("contact_cancelled", _t(
        locale,
        "No problem, nothing was sent. You can request a demo any time.",
        "Pas de problème, rien n’a été envoyé. Vous pouvez demander une démo à tout moment."))}


def _consent_question(text):
    return _reply("contact_consent", text)


def _name(text, c, ask, **_):
    if _asks(text):
        return None
    name = pack.corrected_name(text) if pack.ON else None
    name = name or re.sub(r"[.!]+$", "", _MY_NAME_IS.sub("", text.strip()))
    if pack.ON and pack.odd_name(name) and c.get("odd_name") != name.lower():
        c["odd_name"] = name.lower()  # asked once: said twice, it is their name
        return ask("Sorry, I may have misread that. Could you type your name again?",
                   "Pardon, j’ai peut-être mal lu. Pouvez-vous réécrire votre nom ?")
    if not 2 <= len(name) <= 100:
        return ask("Please tell me your name.", "Quel est votre nom ?")
    c.update(name=name, step="reach")
    return ask(f"Thanks, {name}. What email or phone number should the team use?",
               f"Merci, {name}. Quel courriel ou numéro de téléphone l’équipe doit-elle utiliser ?")


def _reach(text, c, ask, locale, **_):
    email = _EMAIL.search(text)
    phone = _PHONE.search(_EMAIL.sub(" ", text, count=1))
    if not email and not phone:
        return None if _asks(text) else ask("Please enter an email address or a phone number.",
                                            "Entrez un courriel ou un numéro de téléphone.")
    c["email"] = clean_email(re.sub(r"[.,;]+$", "", email[0])) if email else None
    c["phone"] = clean_phone(phone[0]) if phone else None
    if (email and not c["email"]) or (phone and not c["phone"]):
        del c["email"], c["phone"]
        return ask("That doesn’t look right. Please check the email address or phone number.",
                   "Cela ne semble pas correct. Vérifiez le courriel ou le numéro de téléphone.")
    if not c.get("preferredTime") and (c["kind"] == "appointment" or (c["kind"] == "demo_request" and c.get("askWhen"))):
        c["step"] = "when"
        return ask("What day and time suit you best? For example: Tuesday 3 pm, or 14 January at 10 am. The team will confirm"
                   " the time with you.",
                   "Quel jour et quelle heure vous conviennent le mieux ? Par exemple : mardi 15 h, ou le 14 janvier à 10 h."
                   " L’équipe vous confirmera l’heure.")
    if c.get("businessName"):
        return _to_consent(c, locale)
    c["step"] = "business"
    return ask('What is the name of your business? (Or say "skip".)',
               "Quel est le nom de votre entreprise ? (Ou dites « passer ».)")


def _when(text, c, ask, locale, now, time_zone, hours):
    when = re.sub(r"[.!]+$", "", text.strip())
    if not _TIME_WORDS.search(when) or len(when) > 120:
        return None if _asks(text) else ask("Please tell me a day and time that suit you, for example: Tuesday afternoon.",
                                            "Indiquez un jour et une heure qui vous conviennent, par exemple : mardi après-midi.")
    checked = check_when(when, now, time_zone)
    if not checked["ok"]:
        return ask(checked["en"], checked["fr"])
    if closed := _closed_on(when, now, time_zone, hours):
        return ask(f"{closed['en']} What other day and time suit you?",
                   f"{closed['fr']} Quel autre jour et quelle autre heure vous conviennent ?")
    time = c["preferredTime"] = checked.get("labelFr", checked["label"]) if locale == "fr" else checked["label"]
    if c.get("businessName"):
        return _to_consent(c, locale, _t(locale, f"Thanks, I have noted {time}. The team will confirm it with you. ",
                                         f"Merci, j’ai noté : {time}. L’équipe vous le confirmera. "))
    c["step"] = "business"
    return ask(f'Thanks, I have noted {time}. The team will confirm it with you. What is the name of your business? (Or say "skip".)',
               f"Merci, j’ai noté : {time}. L’équipe vous le confirmera. Quel est le nom de votre entreprise ?"
               " (Ou dites « passer ».)")


def _business(text, c, locale, **_):
    if _asks(text):
        return None
    c.update(businessName=None if _SKIP.fullmatch(text) else text.strip()[:120])
    return _to_consent(c, locale)


def _to_consent(c, locale, before=""):
    c["step"] = "consent"
    how = _t(locale, " or ", " ou ").join(x for x in (c.get("email"), c.get("phone")) if x)
    return {"contact": c, "reply": _consent_question(before + _t(
        locale,
        f"May the Deskavo team contact you at {how} about this request? (yes or no)",
        f"L’équipe Deskavo peut-elle vous contacter au {how} au sujet de cette demande ? (oui ou non)"))}


def _consent(text, c, locale, **_):
    if _YES.match(text):
        time = c.get("preferredTime")
        request = {k: c.get(k) for k in ("kind", "name", "email", "phone", "businessName")}
        what = {"appointment": ("appointment", "rendez-vous"), "demo_request": ("demo", "démo")}.get(c["kind"])
        if time and what:
            request["preferredTime"] = time
            said = _t(locale,
                      f"Thank you, {c['name']}. Your {what[0]} request ({time}) is with the team. A person will confirm the time"
                      " with you.",
                      f"Merci, {c['name']}. Votre demande de {what[1]} ({time}) est transmise à l’équipe. Une personne vous"
                      " confirmera l’heure.")
        else:
            said = _t(locale, f"Thank you, {c['name']}. Your request is with the team, and a person will get back to you.",
                      f"Merci, {c['name']}. Votre demande est transmise à l’équipe, et une personne vous répondra.")
        if pack.ON:
            said = pack.only_saved(said) + _t(locale, f" You can also reach us at {pack.EMAIL}.", f" Vous pouvez aussi nous écrire à {pack.EMAIL}.")
        return {"reply": _reply("contact_sent", said), "contact": None, "request": request}
    if _NO.match(text):
        return _cancelled(locale)
    if _asks(text):
        return None
    return {"reply": _consent_question(_t(locale, "Please answer yes or no.", "Répondez oui ou non.")), "contact": c}


def _renamed(name, c, locale):
    """The visitor corrects their name in the middle: it is used from here on, and the question is asked again."""
    c["name"] = name
    fixed = _t(locale, f"Thanks, I’ve corrected your name to {name}.", f"Merci, j’ai corrigé votre nom : {name}.")
    how = _t(locale, " or ", " ou ").join(x for x in (c.get("email"), c.get("phone")) if x)
    en, fr = {
        "reach": ("What email or phone number should the team use?", "Quel courriel ou numéro de téléphone l’équipe doit-elle utiliser ?"),
        "when": ("What day and time suit you best?", "Quel jour et quelle heure vous conviennent le mieux ?"),
        "business": ('What is the name of your business? (Or say "skip".)', "Quel est le nom de votre entreprise ? (Ou dites « passer ».)"),
        "consent": (f"May the Deskavo team contact you at {how} about this request? (yes or no)",
                    f"L’équipe Deskavo peut-elle vous contacter au {how} au sujet de cette demande ? (oui ou non)"),
    }[c["step"]]
    said = f"{fixed} {_t(locale, en, fr)}"
    return {"contact": c, "reply": _consent_question(said) if c["step"] == "consent" else _reply("contact_question", said)}


_STEPS = {"name": _name, "reach": _reach, "when": _when, "business": _business, "consent": _consent}


def continue_contact(text, contact, locale="en", now=None, time_zone="America/Toronto", hours=None):
    if _CANCEL.search(text):
        return _cancelled(locale)
    c = dict(contact)
    if pack.ON and c["step"] != "name" and (name := pack.corrected_name(text)):
        return _renamed(name, c, locale)

    def ask(en, fr):
        return {"reply": contact_question(locale, en, fr), "contact": c}

    return _STEPS[c["step"]](text, c, ask=ask, locale=locale, now=now or now_ms(), time_zone=time_zone, hours=hours)
