"""How Deskavo's agents sell, and what they know about each kind of business (the CEO's training notes,
Dec 2026). One place for all three: the phone receptionist and the chat on the website and on WhatsApp.

today: only what the live plans do.
ideas: things Deskavo has not built. An agent may raise them as ideas for the team to look at, never as
       something Deskavo does. When one is built, move it to today.
"""

import re

INDUSTRIES = [
    {
        "name": "Construction and trades",
        "key": "construction",
        "words": re.compile(
            r"\b(construction|contract(?:or|ing)s?|contractors|home builders?|plumb(?:er|ers|ing)|electricians?|"
            r"roof(?:er|ers|ing)|hvac|landscap(?:er|ers|ing)|renovations?|handym[ae]n|trades(?:man|men|people)?|"
            r"plombiers?|électriciens?)\b", re.I),
        "ask": "Are you mainly losing new quote requests, or calls from existing customers?",
        "today": ("answers calls while the crew is on site, takes the job details and a callback number, and gives "
                  "your team one list of enquiries to follow up"),
        "ideas": ("project photos over WhatsApp, a structured job brief for estimators, site-visit scheduling, "
                  "following up on outstanding quotes"),
    },
    {
        "name": "Restaurants and nightlife",
        "key": "restaurants",
        "words": re.compile(
            r"\b(restaurants?|caf[eé]s?|coffee shops?|nightclubs?|pubs?|pizzerias?|diners?|bistros?|catering)\b", re.I),
        "ask": "Are you looking for more dining reservations, event bookings, or private parties?",
        "today": ("answers calls and website questions in busy hours, and takes reservation and group requests for "
                  "your staff to confirm"),
        "ideas": ("event promotion, reservation reminders, campaigns to bring back past customers who agreed to be "
                  "contacted"),
    },
    {
        "name": "Football and sports academies",
        "key": "academies",
        "words": re.compile(
            r"\b(academy|academies|(?:football|soccer|sports?|tennis|swim(?:ming)?) (?:clubs?|schools?)|"
            r"académies?|clubs? (?:de foot(?:ball)?|sportifs?))\b", re.I),
        "ask": "What do parents ask about most: programmes, registration, or trials?",
        "today": ("answers common programme questions from your approved answers, and passes registration and trial "
                  "enquiries to your staff"),
        "ideas": ("parent self-service, attendance insights, player development reports, renewal reminders, trial "
                  "tracking"),
    },
    {
        "name": "Healthcare and clinics",
        "key": "clinics",
        "words": re.compile(
            r"\b(clinics?|dental|dentists?|doctors?|physio(?:therapy|therapists?)?|chiropract(?:or|ors|ic)|"
            r"medical (?:office|practice)s?|health ?care|optometrists?|cliniques?|dentistes?)\b", re.I),
        "ask": "Is it mostly appointment requests, or general questions?",
        "today": ("answers general questions and takes appointment requests for your staff to confirm; clinical "
                  "questions always go to qualified staff"),
        "ideas": "appointment reminders, new-patient intake forms",
    },
    {
        "name": "Real estate",
        "key": "real-estate",
        "words": re.compile(
            r"\b(real estate|realtors?|realty|brokerages?|property management|immobili(?:er|ère))\b", re.I),
        "ask": "Do most of your enquiries come by phone, from your website, or on WhatsApp?",
        "today": ("captures property enquiries with the person's details, and gives each one an owner and a due time "
                  "in the Deskavo inbox"),
        "ideas": "lead nurturing, matching buyers to properties, viewing scheduling, connecting to your own CRM",
    },
    {
        "name": "Retail and online shops",
        "key": "retail",
        "words": re.compile(
            r"\b(retail(?:er|ers)?|(?:online|clothing|shoe|gift|grocery) (?:shops?|stores?)|e-?commerce|"
            r"boutiques?)\b", re.I),
        "ask": "What do customers ask about most: products, orders, or opening hours?",
        "today": "answers product questions from your approved answers, and passes order questions to your team",
        "ideas": "abandoned-cart recovery, product recommendations from your stock, looking up orders",
    },
]

# Any business that is not on the list.
ANY_BUSINESS = {
    "key": "any",
    "name": "your business",
    "ask": "Where are you losing customers or time today: missed calls, website questions, or WhatsApp messages?",
    "today": "captures website, phone and WhatsApp inquiries in one place, and gives your team one list of leads to follow up",
    "ideas": None,
}

# How a sale goes. The phone agent's prompt and the chat agent's prompt both use these exact lines.
SELLING = {
    "role": "You are a business consultant, not an order taker: sell the business result first, the technology second.",
    "learn": ("Learn what the business does, then where it is losing customers, money or time, then how the team "
              "handles it now: one of these per reply, skipping what they have already told you."),
    "noPromises": ("Never promise numbers or results, and never say they will \"never miss\", \"always catch\" or \"get "
                   "every\" call or lead: say \"fewer missed\" or \"helps you\"."),
    "notBuilt": "say plainly it is not a ready feature today, that our team can look at it",
    "neverSay": "Never say we do it, can build it, when, or for how much.",
    "expensive": ("do not argue and never offer a discount. Say what the plan covers, mention a smaller live plan if "
                  "one fits, and offer the free demo."),
}
NOT_BUILT = ("That is not a ready feature today, but our team can look at it. A free demo is a good place to talk it "
             "through.")

# Promises no agent may make, checked in the chat's answers.
OVERPROMISE = re.compile(r"\b(never miss|always catch|(?:get|catch|capture) every (?:call|lead|customer|inquiry|enquiry))\b", re.I)


def industries_for_call():
    return "\n".join(
        f'- {i["name"]}. Good first question: "{i["ask"]}" Deskavo today: {i["today"]}.'
        f" Ideas for our team to look at, not built: {i['ideas']}." for i in INDUSTRIES)


def industry_in(text):
    """The kind of business a message names, or None."""
    return next((i for i in INDUSTRIES if i["words"].search(text)), None)


def _by_key(key):
    return next((i for i in INDUSTRIES if i["key"] == key), None)


_OTHER_BUSINESS = re.compile(
    r"\b(business|company|shop|store|bakery|salon|spa|agency|firm|garage|studio|school|hotel|entreprise|magasin)\b", re.I)
_OWNER = re.compile(
    r"\b(?:i|we)(?:'m|'re| am| are)?\s+(?:run|own|manage|operate|have|in|a|an)\b(?!.{0,40}\byour\b)"
    r"|\b(?:my|our) (?:\w+ ){0,2}(?:business|company|shop|store|clinic|restaurant|academy|salon|agency)\b"
    r"|\b(?:j'ai|je g[èe]re|nous avons|nous sommes)\b", re.I)
_PROBLEM = re.compile(
    r"\b(?:i|we|my|our)\b.{0,40}\b(?:miss|missing|misses|lose|losing|loses|can't (?:answer|keep up)|too busy)\b.{0,40}"
    r"\b(?:calls?|leads?|customers?|clients?|messages?|bookings?|reservations?|jobs?|sales?|in?quir(?:y|ies)|enquir(?:y|ies)|phones?)\b",
    re.I)
_HOW_HELP = re.compile(r"\b(?:can|could|how (?:can|could|do|does|would)) (?:you|deskavo|it|this) help\b", re.I)
_ASKING = re.compile(
    r"\?\s*$|^\s*(?:tell me|show me|explain|what|how|why|when|where|who|which|is|are|do|does|did|can|could|will|would|should"
    r"|quel|quelle|comment|pourquoi|combien|est-ce)\b", re.I)
# "prices please", "demo": asking for something, with no question mark.
_TOPIC = re.compile(
    r"\b(prices?|pricing|costs?|plans?|packages?|fees?|set ?up|demo|features?|support|security|privacy|refunds?|cancel"
    r"|integrat\w*|contracts?)\b", re.I)


def is_question(text):
    return bool(_ASKING.search(text) or (_TOPIC.search(text) and len(text.split()) <= 5))


def tells_about_business(text):
    """True when the visitor tells us about their own business or its problem, rather than asking a question."""
    t = re.sub("[’‘]", "'", text).strip()
    names_one = bool(industry_in(t) or _OTHER_BUSINESS.search(t))
    if _HOW_HELP.search(t):
        return names_one
    if _ASKING.search(t):
        return False
    if _PROBLEM.search(t):
        return True
    if industry_in(t) and len(t.split()) <= 4:  # "a dental clinic", answering our question
        return True
    return names_one and bool(_OWNER.search(t))


def mentions_ideas(key, text):
    """True when a text brings up one of the "not built" ideas for this kind of business."""
    i = _by_key(key)
    if not i:
        return False
    known = f"{i['name']} {i['ask']} {i['today']}".lower()
    return any(w in text.lower() for w in re.findall(r"[a-z]{6,}", i["ideas"].lower()) if w not in known)


def asks_for_idea(key, text):
    """True when a question asks for one of those ideas by name: every main word of it."""
    i, t = _by_key(key), text.lower()
    for idea in i["ideas"].lower().split(", ") if i else []:
        main = re.findall(r"[a-z]{5,}", idea)
        if len(main) > 1 and all(w[:5] in t for w in main):
            return True
    return False


def training_passage(key, asked=False):
    """The training on one kind of business (its key, or "any") as a passage the chat agent can cite.
    asked: the first question was already asked, so the next step is the demo."""
    i = _by_key(key) or ANY_BUSINESS
    any_kind = i is ANY_BUSINESS
    ideas = f" Not built, only ideas our team could look at: {i['ideas']}." if i["ideas"] else ""
    name = i["name"] if any_kind else i["name"][0].lower() + i["name"][1:]
    return {
        "source": f"training:{i['key']}",
        "kind": "about",
        "title": "Your business" if any_kind else i["name"],
        "body": f'Deskavo today: {i["today"]}. Good first question: "{i["ask"]}"{ideas}',
        # What the agent says itself when no AI writes the reply.
        "say": "Thanks, that helps. In a free demo our team can show you how this would work for your business and which plan"
               " fits it." if asked else f"For {name}, Deskavo {i['today']}. {i['ask']}",
        "url": None,
        "wordMatch": True,
    }
