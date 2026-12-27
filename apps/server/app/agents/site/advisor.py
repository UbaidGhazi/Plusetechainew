"""The plan advisor (docs/agent.md, step 4). A few short questions, then the plan that fits, with its price and
limits read from PLANS, never written here. No AI: the same answers always give the same recommendation.

    wants_advice(text)            True for "Which plan is right for me?"
    advise(text, advisor, locale) {"reply", "advisor", "recommendation"?}, or None when the message is not an
                                  answer to the advisor's question (the visitor asked something else)

advisor (saved with the chat between turns): {step: "channels" | "calls" | "chats", channels, calls, chats}
"""

import re

from ...shared import DATA, PLANS, format_cad, plan_by_code
from .. import pack

_WANTS = re.compile(
    r"\b(which|what) (plan|package|option|product)s?\b.{0,40}"
    r"\b(right|best|fit|fits|suit|suits|need|should|for me|for us|for my|for our)\b"
    r"|\b(recommend|suggest)\b.{0,20}\b(plan|package|something)\b|\bhelp me (choose|pick|decide)\b"
    r"|\b(not sure|unsure) which (plan|package)\b"
    r"|\b(quel|quelle) (forfait|offre)\b.{0,40}\b(pour moi|pour nous|me convient|choisir|adapt)"
    r"|\b(conseiller|recommander) un forfait\b", re.I)
_CHANNELS = {
    "phone": re.compile(r"\b(phones?|calls?|calling|telephone|voice|receptionist|t[ée]l[ée]phone|appels?)\b", re.I),
    "website": re.compile(r"\b(web ?site|site|web|chat|chats|online form|forms?|site web|clavardage)\b", re.I),
    "whatsapp": re.compile(r"\bwhats ?app\b", re.I),
}
_OTHER = re.compile(
    r"\b(reviews?|google reviews?|booking page|social|instagram|facebook|posts?|content|avis|réseaux)\b", re.I)
_NOT_SURE = re.compile(
    r"\b(not sure|no idea|don'?t know|dunno|unsure|no clue|je ne sais pas|aucune idée|pas sûr)\b", re.I)
_NONE = re.compile(r"\s*(none|zero|no|nope|aucun|aucune|non)\b", re.I)
_QUESTION = re.compile(
    r"\?\s*$|^\s*(what|how|why|when|where|who|is|are|do|does|can|could|will|qu|comment|pourquoi|combien|est-ce)\b", re.I)


def wants_advice(text):
    return bool(_WANTS.search(text))


def _t(locale, en, fr):
    return fr if locale == "fr" else en


def _number(text):
    if _NONE.match(text):
        return 0
    m = re.search(r"\d+", re.sub(r"(\d),(\d{3})", r"\1\2", text))
    return int(m[0]) if m else None


_QUESTIONS = {
    "channels": (
        "Happy to help you choose. Where do your customers reach you most: phone calls, your website, or WhatsApp?"
        " You can name more than one.",
        "Avec plaisir. Où vos clients vous joignent-ils le plus : par téléphone, sur votre site web ou sur WhatsApp ?"
        " Vous pouvez en nommer plusieurs."),
    "calls": (
        'About how many minutes of phone calls do you get a month? A rough number is fine, or say "not sure".',
        "Environ combien de minutes d’appels recevez-vous par mois ? Un chiffre approximatif suffit, ou dites"
        " « je ne sais pas »."),
    "chats": (
        'About how many website chats or form messages a month? A rough number is fine, or say "not sure".',
        "Environ combien de conversations ou de messages de formulaire sur votre site par mois ? Un chiffre approximatif"
        " suffit, ou dites « je ne sais pas »."),
}


def _reply(kind, text, action=None, link=None, sources=()):
    return {"kind": kind, "text": text, "action": action, "link": link, "sources": list(sources), "by": "advisor"}


def _ask(step, locale):
    return _reply("advisor_question", _t(locale, *_QUESTIONS[step]))


def _page_for(code):
    s = next((x for x in DATA["SOLUTIONS"] if x["planCode"] == code), None)
    return f"/solutions/{s['slug']}" if s else "/pricing"


def setup_text(plan):
    return plan.get("setupNote") or f"{format_cad(plan['setupCents'])} setup"


def _price(p, locale):
    return f"{format_cad(p['monthlyCents'])}/{_t(locale, 'month', 'mois')}, {setup_text(p)}"


def recommend(channels, calls=None, chats=None, locale="en"):
    """The plan(s) for the visitor's answers, and the reply that explains them."""
    phone, web, whatsapp = ("phone" in channels), ("website" in channels), ("whatsapp" in channels)
    wa = "whatsapp_lead_desk_care"
    main = "phone_web_lead_desk" if phone and web else "ai_receptionist" if phone else "website_lead_desk" if web else wa
    codes = [main, wa] if whatsapp and main != wa else [main]
    p, w = plan_by_code(main), plan_by_code(wa)

    covers = [
        phone and _t(locale, "your phone calls", "vos appels"),
        web and _t(locale, "your website chat", "le clavardage de votre site"),
        main == wa and _t(locale, "your WhatsApp messages", "vos messages WhatsApp"),
    ]
    covers = _t(locale, " and ", " et ").join(c for c in covers if c)
    lines = [_t(
        locale,
        f"Based on what you told me, the {p['name']} fits: it handles {covers}. {_price(p, locale)}. Included: {p['limitsText']}.",
        f"D’après vos réponses, le forfait {p['name']} convient : il s’occupe de {covers}. {_price(p, locale)}."
        f" Inclus (en anglais) : {p['limitsText']}.")]
    if main == "phone_web_lead_desk" and pack.price_approved(p):
        apart = format_cad(sum(plan_by_code(c)["monthlyCents"] for c in ("ai_receptionist", "website_lead_desk")))
        lines.append(_t(
            locale,
            f"That is less than the AI Receptionist and the Website Lead Desk taken separately ({apart}/month together).",
            f"C’est moins que l’AI Receptionist et le Website Lead Desk pris séparément ({apart}/mois ensemble)."))
    over = []
    minutes, sessions = p["allowances"].get("voiceMinutes"), p["allowances"].get("chatSessions")
    if calls and minutes and calls > minutes:
        over.append(_t(locale, f"about {calls} call minutes, more than the {minutes} included",
                       f"environ {calls} minutes d’appels, plus que les {minutes} incluses"))
    if chats and sessions and chats > sessions:
        over.append(_t(locale, f"about {chats} chats, more than the {sessions} included",
                       f"environ {chats} conversations, plus que les {sessions} incluses"))
    if over:
        lines.append(_t(
            locale,
            f"You mentioned {' and '.join(over)}. The team will go through the options with you in the demo.",
            f"Vous avez mentionné {' et '.join(over)}. L’équipe verra les options avec vous pendant la démo."))
    if len(codes) > 1:
        lines.append(_t(locale, f"For WhatsApp, the {w['name']} can be added: {_price(w, locale)}.",
                        f"Pour WhatsApp, le {w['name']} peut s’ajouter : {_price(w, locale)}."))
    if pack.ON and locale == "en":
        lines.append(pack.GROWTH_ALSO)
    lines.append(_t(locale, "Request a free demo to see it working for your business.",
                    "Demandez une démo gratuite pour le voir fonctionner pour votre entreprise."))
    return {
        "reply": _reply("recommendation", pack.without_prices(" ".join(lines)), "demo", {"href": _page_for(main), "title": p["name"]},
                        [f"plan:{c}" for c in codes]),
        "recommendation": {"planCodes": codes, "channels": channels, "calls": calls, "chats": chats},
    }


def _other_needs(locale):
    soon = ", ".join(p["name"] for p in PLANS if p.get("comingSoon"))
    return _reply("recommendation", _t(
        locale,
        "Today Deskavo handles phone calls, website chat and WhatsApp. These plans are coming soon and cannot be ordered yet:"
        f" {soon}. Request a demo and the team will talk through what fits your business.",
        "Aujourd’hui, Deskavo s’occupe des appels, du clavardage sur votre site et de WhatsApp. Ces forfaits arrivent bientôt"
        f" et ne peuvent pas encore être commandés : {soon}. Demandez une démo et l’équipe verra avec vous ce qui convient.",
    ), "demo", {"href": "/pricing", "title": _t(locale, "Plans and prices", "Forfaits et prix")})


def advise(text, advisor, locale="en"):
    """One advisor turn. None when the message is not an answer (the advisor then stops)."""
    a = dict(advisor) if advisor else {"step": "channels", "channels": []}
    if a["step"] == "channels":
        found = [name for name, pattern in _CHANNELS.items() if pattern.search(text)]
        if not found:
            if _OTHER.search(text):
                return {"reply": _other_needs(locale), "advisor": None}
            return None if advisor else {"reply": _ask("channels", locale), "advisor": a}
        a["channels"] = found
    else:
        unsure = _NOT_SURE.search(text)
        n = None if unsure else _number(text)
        if n is None and not unsure:
            return None if _QUESTION.search(text) else {"reply": _ask(a["step"], locale), "advisor": a}  # asked again
        a[a["step"]] = n

    if "phone" in a["channels"] and "calls" not in a:
        a["step"] = "calls"
    elif "website" in a["channels"] and "chats" not in a:
        a["step"] = "chats"
    else:
        return {**recommend(a["channels"], a.get("calls"), a.get("chats"), locale), "advisor": None}
    return {"reply": _ask(a["step"], locale), "advisor": a}
