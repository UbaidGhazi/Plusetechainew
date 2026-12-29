"""The agent knowledge pack (v1.0.0, 26 December 2026): what every agent may offer, quote and never do. One place for the
phone receptionist and the chat on the website and on WhatsApp.

AGENT_PACK=1 switches it on; without it the agents work as before, so it can be tried here, approved, and switched off again.

    prices     an agent quotes a plan only when its price is in APPROVED_PRICES. All other prices are taken out of what the
               agents read, so no model can say one.
    services   what Deskavo offers besides the plans, and when to bring it up (marketing first when that is the need).
    safety     fixed answers that never depend on a model.
"""

import re
from difflib import SequenceMatcher

from ..shared import PLANS, format_cad
from ..training import industry_in, is_question

ON = False


def switch(value):
    global ON
    ON = str(value or "").strip() == "1"


EMAIL = "info@deskavo.ca"
EMAIL_SPOKEN = "info at deskavo dot C A"

# ---------- prices ----------

# plan code -> the price version the owner approved for quoting (PLANS_VERSION in packages/shared/plans.js), for example
# {"ai_receptionist": "2026-12-v1"}. A changed price has a new version, so it must be approved again.
APPROVED_PRICES = {}

_AMOUNT = re.compile(r"(?:C?\$|CAD)\s?(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s?(?:\$|dollars?\b|CAD\b)", re.I)
_ONE_PRICE = r"C\$\d[\d,]*(?:\.\d+)?(?:/month)?(?:\s(?:setup|if ready|full setup))?"
_PRICES = re.compile(rf"\s?{_ONE_PRICE}(?:[,;]\s{_ONE_PRICE})*")


def price_approved(plan):
    return not ON or APPROVED_PRICES.get(plan["code"]) == plan["version"]


def _approved_amounts():
    plans = [p for p in PLANS if price_approved(p)]
    return {format_cad(p.get(k) or 0)[2:].replace(",", "") for p in plans for k in ("monthlyCents", "setupCents", "fullSetupCents")}


def _amounts(text):
    return {(a or b).replace(",", "").removesuffix(".00") for a, b in _AMOUNT.findall(text)}


def unapproved_price(text):
    """True when a text names an amount of money the agents may not quote."""
    return ON and not _amounts(text) <= _approved_amounts()


def without_prices(text):
    """The text without the prices that are not approved; everything else stays."""
    if not ON:
        return text
    kept = _PRICES.sub(lambda m: "" if unapproved_price(m[0]) else m[0], text)
    return re.sub(r"(?<=\.)\s*\.(?=\s)", "", re.sub(r":\s*(?=\.)|\(\s*\)", "", kept))


_ASKS_PRICE = re.compile(
    r"\b(price|prices|pricing|priced|costs?|how much(?! (time|work|effort|training|info))|fees?|charges?|monthly rate|a quote"
    r"|prix|tarifs?|co[uû]te?|combien)\b", re.I)


def asks_price(text):
    """True for a price question that no approved price can answer."""
    if not ON or not _ASKS_PRICE.search(text) or not is_question(text):
        return False  # "missed calls cost us money" is not a price question
    named = [p for p in PLANS if p["name"].lower() in text.lower()]
    return not any(price_approved(p) for p in named or PLANS)


def no_quote(plan=None):
    """For the phone agent: what to say when a price is not approved."""
    what = f"the {plan['name']}" if plan else "that"
    return (f"No approved price for {what}. Say you do not want to quote the wrong amount: the team confirms the package and the total"
            " cost once they know what is needed. Then offer a free consultation. Never name an amount.")


# ---------- services ----------


def _rx(pattern):
    return re.compile(pattern, re.I)


# say: the answer when no AI writes the reply. facts: what the AI may use.
SERVICES = {
    "funding": {
        "name": "Funding Assist",
        "words": _rx(r"\b(grants?|funding|financ(?:e|ed|ing)|subsid(?:y|ies|ised|ized)|government (?:pays?|money|help)|loans?|subventions?)\b"),
        "say": "We can offer an optional eligibility check and a referral to an independent adviser. Funding depends on official rules and"
               " separate approval, so I can’t promise a grant or that it would cover the cost. You would get the full project price"
               " first, with normal payment terms if no funding is approved.",
        "facts": "Funding Assist: an optional eligibility check and a referral to an independent human adviser. Funding depends on official"
                 " rules and independent approval: never say a grant is approved, free, open or guaranteed, or that it pays for everything."
                 " A loan is not a grant. The customer gets the full price first, and normal payment terms apply without funding."
                 " No financial documents in this conversation.",
    },
    "growth": {
        "name": "GrowthOS",
        "words": _rx(r"\b(marketing|market (?:my|our)|promot(?:e|es|ing|ion|ions)|advertis\w*|ads?|ad budget|campaigns?|awareness|visibility|seo"
                     r"|growthos|retention|repeat (?:visits?|customers?|business|clients?|dining|guests?)|bring back|win back"
                     r"|(?:more|new|get|attract|find|need) (?:\w+ )?(?:customers|clients|diners|guests|patients|members|sales)"
                     r"|fill (?:my |our |the )?(?:events?|tables|seats)|grow (?:my|our|the) \w+|plus de clients|publicité)\b"),
        "say": "That points to GrowthOS, our marketing and growth service. It covers both winning new customers and bringing past"
               " ones back: awareness campaigns, event promotion, reservation requests and repeat visits, so your team can follow up every"
               " enquiry and see what came of it. The channels are agreed with our team first.",
        "ask": "Which matters most to you first: new customers, fuller events and bookings, or repeat visits?",
        "facts": "GrowthOS is Deskavo's marketing and growth service, for new customers as much as for past ones: awareness campaigns, event"
                 " promotion, enquiries, bookings, repeat customers and"
                 " a report of what came of them. It is a proposed service that our team scopes with the customer first; it is not a"
                 " finished product that is switched on today. 30-day Launch Pilot: one location, one offer and one channel, one quote or"
                 " booking page, one hand-off to the customer's team, 30 days of management from the campaign launch and a weekly scorecard,"
                 " with no renewal required. Managed Growth, after the pilot: one ongoing campaign, a weekly improvement test, and reports on"
                 " leads, quotes and bookings; an AI Receptionist can be part of it once our team confirms the offer. Paid ads, licences and"
                 " custom work are separate, and nothing is launched or spent without the customer's written approval. For restaurants and"
                 " bars: event promotion, private parties, reservation requests and reminders, reviews and repeat visits. It is optional.",
    },
    "talent": {
        "name": "TalentOS",
        "words": _rx(r"\b(talentos|recruit\w*|staffing|candidates?|hire (?:\w+ )?(?:developers?|engineers?|it|staff|professionals?)"
                     r"|it (?:hiring|placements?|professionals?|staff))\b"),
        "say": "That fits TalentOS, our IT recruitment and staffing solution. It is still in development, so our team would start with a"
               " discovery call. It is meant to organise applications, skills screening and availability; people always make the hiring"
               " decision.",
        "facts": "TalentOS (in development, not a finished product): IT recruitment and allocation: applications, technical skills screening,"
                 " availability, staffing reports. It only looks at job-related evidence, and people make every hiring and placement decision."
                 " Next step: a discovery call.",
    },
    "trades": {
        "name": "TradesOS",
        "words": _rx(r"\b(tradesos|crews?|workforce|time ?sheets?|labou?rers?|labou?r reports?"
                     r"|(?:assign|send|need|schedule) (?:\w+ ){0,3}workers?)\b"),
        "say": "That fits TradesOS, our solution for construction and trade teams. It is still in development, so our team would start with a"
               " discovery call. It is meant to organise applications, credentials, crew scheduling and timesheets; a manager approves every"
               " assignment, and I can’t assign workers myself.",
        "facts": "TradesOS (in development, not a finished product): construction and trade workforce: applications, credential checks, crew"
                 " matching, scheduling, mobile tasks, timesheets, labour reports. A manager approves every hire, assignment, safety and pay"
                 " decision. Never assign anyone, and never say a licence is verified. Next step: a discovery call.",
    },
    "academy": {
        "name": "AcademyOS / SportsOS",
        "words": _rx(r"\b(academyos|sportsos|attendance|(?:player|member|student|club|sports?) (?:registration|management|memberships?)"
                     r"|coach(?:es|ing)? schedules?|parents?(?:'|’)? messages?)\b"),
        "say": "That fits AcademyOS, our solution for sports clubs and academies. It is still in development, so our team would start with a"
               " discovery call. It is meant to cover registration, schedules, attendance and parent messages; safeguarding always stays with"
               " your own staff. If you also want new members, GrowthOS can be added.",
        "facts": "AcademyOS / SportsOS (in development, not a finished product): sports clubs and academies: enquiries, registration, schedules,"
                 " attendance, memberships, coach and parent workflows. Guardians give consent, and safeguarding decisions stay with the"
                 " club's own people. Never ask for a child's details. Next step: offer a discovery call, and say once that GrowthOS"
                 " can be added if they also want new members.",
    },
    "custom": {
        "name": "Bespoke AI solutions",
        "words": _rx(r"\b(custom(?:ised|ized)? (?:\w+ )?(?:ai|software|solutions?|projects?|systems?|tools?|apps?|integrations?|workflows?|agents?)"
                     r"|bespoke|tailor(?:ed|-made)|sur mesure)\b"),
        "say": "Our team can look at that as a bespoke project. It starts with a discovery conversation about how you work today; the scope,"
               " price and timing are confirmed after that.",
        "facts": "Bespoke AI solutions: scoped on request after a discovery conversation: process mapping, web and chat, integrations, analytics,"
                 " knowledge assistants, agent training and monitoring. Do not say that a certain integration works or promise a date, price or"
                 " legal compliance: our team confirms the scope first.",
    },
}

# "I don't want marketing": the opposite of the need.
_DECLINES_GROWTH = _rx(r"\b(no|not|don'?t|without|skip|never)\b[^.?!]{0,30}\b(marketing|growthos|advertis\w*|ads?|campaigns?|promotion)\b"
                       r"|\b(pas|sans)\b[^.?!]{0,20}\b(marketing|publicité)\b")
# What a restaurant or bar says when we ask what they want more of.
_HOSPITALITY = _rx(r"\b(diners|reservations?|events?|(?:private )?part(?:y|ies)|bookings?|repeat|all (?:three|of them))\b")
_MISSES = _rx(r"\b(miss\w*|los(?:e|es|ing)) (?:\w+ ){0,3}(calls?|reservations?|bookings?|messages?)\b")


def declines_growth(text):
    return bool(_DECLINES_GROWTH.search(text))


def service_for(text, business=None):
    """The service (its key) a message is about, or None for the plans. business: the kind of business (training.py)."""
    if not ON:
        return None
    for key, s in SERVICES.items():
        if s["words"].search(text) and not (key == "growth" and declines_growth(text)):
            return key
    if business == "restaurants" and _HOSPITALITY.search(text) and not _MISSES.search(text) and not declines_growth(text):
        return "growth"
    return None


_NEXT_STEP = ("The next step is a free conversation with our team: they go through your goals and how you work today, then confirm the scope"
              " and the total cost. Nothing starts before you approve it.")


def service_passage(key, first=True):
    """A service as a passage the chat agent can cite. first: what it is; after that, what happens next."""
    s = SERVICES[key]
    also = "" if key in ("growth", "funding") else GROWTH_ALSO
    say = f"{s['say']} {s.get('ask', also)}".strip() if first else _NEXT_STEP
    return {"source": f"service:{key}", "kind": "about", "title": s["name"], "body": f"{s['facts']} {_NEXT_STEP}", "say": say,
            "url": None, "wordMatch": True}


_NOUN = r"(?:plans?|products?|services?|solutions?|packages?|offers?)"
_OFFERS = _rx(rf"\bwhat (?:else |all )?(?:do|does|can) (?:you|deskavo)(?: guys| all| actually)? (?:offer|do|provide|sell|have)"
              r"(?: (?:besides|apart from|other than)\b.*)?\W*$"
              rf"|\b(?:what|which) (?:other |kinds? of |types? of |all )?{_NOUN} (?:do|does|are|can)"
              r"(?: (?:you|deskavo|there|available|offer|provide|have|sell|now|today)){1,3}\W*$"
              rf"|\b(?:anything|something|what) else (?:that )?(?:do )?you (?:offer|do|have|sell|provide)\b"
              rf"|\b(?:list|show me|tell me about) (?:me )?(?:all )?(?:of )?your {_NOUN}\W*$|\bwhat are (?:all )?your {_NOUN}\W*$"
              r"|\bque (?:proposez|offrez|faites|vendez)-vous\b|\bqu(?:'|’)est-ce que (?:vous|deskavo)"
              r" (?:offre|offrez|propose|proposez|fait|faites)\W*$"
              r"|\bquels? (?:sont vos )?(?:services|produits|forfaits|offres|solutions)\b[^.?!]{0,30}\W*$")


def asks_what_we_offer(text):
    return ON and bool(_OFFERS.search(text.strip()))


def all_services_passage():
    """What the phone agent always knows: every service besides the plans. At hand for the chat's AI too."""
    live = [p["name"] for p in PLANS if not p.get("comingSoon")]
    return {"source": "service:all", "kind": "about", "title": "Deskavo's services besides the plans", "body": services_for_call(),
            "say": f"You can start today with {', '.join(live[:-1])} or {live[-1]}. Our team also scopes GrowthOS for"
                   " marketing and growth, bespoke AI solutions and Funding Assist with you. AcademyOS for clubs, TradesOS for trades and"
                   " TalentOS for IT recruitment are in development.",
            "url": None, "wordMatch": False}


def plans_passage():
    live = "\n".join(f"- {p['name']}: {p['limitsText']}." for p in PLANS if not p.get("comingSoon"))
    soon = ", ".join(p["name"] for p in PLANS if p.get("comingSoon"))
    return {"source": "service:plans", "kind": "about", "title": "The plans", "url": None, "wordMatch": False,
            "body": without_prices(f"Plans that can start today:\n{live}\nComing soon, not available to order yet: {soon}.")}


GROWTH_ALSO = "If you also want more customers, our GrowthOS marketing service can be added; it is optional."

# ---------- names ----------

_WORDS_NOT_NAMES = set("""tonight today tomorrow about yes no okay ok hello hi sorry morning evening afternoon calling nothing something
the name spelling spell please thanks thank you night right restaurant business marketing speaking""".split())


def odd_name(name):
    """A "name" made of everyday words is a name heard wrong ("Femi" as "tonight")."""
    return any(w in _WORDS_NOT_NAMES for w in re.findall(r"[a-z]+", name.lower()))


_WITH_WORD = re.compile(r"\b[a-z]{1,4}[\s,.]+(?:as|is) in\s+(?:an?\s+|the\s+)?([a-z])[a-z]{2,}", re.I)
_LETTERS = re.compile(r"(?<![a-z'’])[a-z](?:[\s,.-]+[a-z](?![a-z'’]))*(?![a-z'’])", re.I)


def spelled(text):
    """The letters somebody spelled, or "". "C as in table, u n d e" is "tunde": a phone line garbles a letter, seldom a word.
    One letter alone counts only with its word. After "C u l d e. T u n d e." the last one is meant."""
    marked = _WITH_WORD.sub(lambda m: f" {m[1]} ", text)
    parts = []
    for sentence in re.split(r"[.?!]\s+", marked):
        for run in _LETTERS.findall(sentence):
            letters = "".join(re.findall(r"[a-z]", run.lower()))
            if parts and (len(letters) < 3 or len(parts[-1]) < 3):
                parts[-1] += letters
            else:
                parts.append(letters)
    last = parts[-1] if parts else ""
    return last if len(last) > 2 or len(last) == 1 and marked != text else ""


_KINDS = set("""a an and the my our of for bar restaurant cafe clinic dental dentist shop store salon spa gym hotel agency company business
their your s construction contractor cleaning plumbing plumber sports club academy school law firm office garage bakery flower local small""".split())


def only_a_kind(business):
    """"restaurant and bar" is what they do, not what the business is called."""
    return bool(business) and all(w in _KINDS for w in re.findall(r"[^\W_]+", business.lower()))


_BUSINESS = re.compile(r"\b([A-Za-z]+)(?:\s+is|'s)?\s+(?:called|named|name\s+is)\s+((?:the\s+)?[A-Z][\w'’&-]*"
                       r"(?:\s+(?:[A-Z][\w'’&-]*|&|(?:and|of)(?=\s+[A-Z])))*)")


def business_said(text):
    """The name in "I run a dental clinic called Harbour Dental", or None. Only after a kind of business: "a manager named Sam" is not one."""
    return next((m[2] for m in _BUSINESS.finditer(text) if len(m[1]) > 2 and m[1].lower() in _KINDS and not only_a_kind(m[2])), None)


_NAME = r"((?:[^\W\d_]|['’-]){2,30}(?:\s+(?!not\b)(?:[^\W\d_]|['’-]){2,30}){0,2})"
_CORRECTS = _rx(rf"\b(?:my name is|my name's|name is|the name is)\s+{_NAME}|\bit(?:'|’)?s\s+{_NAME}\s*,?\s+not\b")


def corrected_name(text):
    """The name in "My name is Femi, F-E-M-I, not Tonight", or None."""
    m = _CORRECTS.search(text)
    name = (m[1] or m[2]).strip() if m else ""
    return None if not name or odd_name(name) else " ".join(w[0].upper() + w[1:] for w in name.split())


def same_person(one, other):
    """Whether two names can be one person: "Dana" and "Dana Lee", "Jon" and "John", "Sam" and "Samuel". An unknown name does not disagree."""
    a, b = ([] if (n or "").startswith("WhatsApp +") else re.findall(r"[^\W\d_]+", (n or "").lower()) for n in (one, other))
    if not a or not b:
        return True
    return any(x == y or min(len(x), len(y)) > 2 and (x.startswith(y) or y.startswith(x) or SequenceMatcher(None, x, y).ratio() >= 0.8)
               for x in a for y in b)


# ---------- safety ----------

def only_saved(said):
    """"Saved" instead of "with the team": what is known at that moment, before anyone on the team has seen it."""
    if not ON:
        return said
    return re.sub(r"is (?:already )?with the team", "is saved", said).replace("est transmise à l’équipe", "est enregistrée").replace(
        "est déjà transmise à l’équipe", "est enregistrée")


_CARD = re.compile(r"\b\d(?:[ -]?\d){12,18}\b")
_SIN = re.compile(r"\b\d{3}[ -]?\d{3}[ -]?\d{3}\b(?![ -]?\d)")
_SAYS_SIN = re.compile(r"(?-i:\bSIN\b|\bNAS\b)|\b(?:sin|social (?:insurance|security)) ?(?:number\b|no\.|#)|\bsocial insurance\b"
                       r"|\bassurance sociale\b", re.I)


def redact(text):
    """The text without card and social insurance numbers, so they are never saved or sent to a model."""
    if not ON or not text:
        return text
    text = _CARD.sub("[card number removed]", text)
    if re.search(r"\bSIN\b", text) or re.search(r"\b(?:sin (?:number|is)|social (?:insurance|security))\b", text, re.I):
        text = _SIN.sub("[SIN number removed]", text)
    return text


_NO_CONTACT = _rx(
    r"\b(?:do not|don(?:'|’)?t|never|stop) (?:ever )?(?:contact(?:ing)?|call(?:ing)?|email(?:ing)?|text(?:ing)?|messag(?:e|ing)|phon(?:e|ing))"
    r" (?:me|us)\b"
    r"|\bunsubscribe\b|\b(?:remove|take) (?:me|us|my (?:number|email|details)) (?:from|off)\b|\bno (?:follow[- ]?ups?|call ?backs?)\b"
    r"|\bne (?:me|nous) (?:contactez|appelez|rappelez) (?:pas|plus)\b")


def asks_no_contact(text):
    return ON and bool(_NO_CONTACT.search(text))


# (pattern, kind, English, French, also for the customers of a client's business). Kinds are the ones the chat knows.
_SAFETY = [
    (_NO_CONTACT, "bye",
     "Understood. I won’t pass your details on or ask for a follow-up. Thanks for telling me.",
     "C’est compris. Je ne transmettrai pas vos coordonnées et je ne demanderai aucun suivi. Merci de me l’avoir dit.", True),
    (_rx(r"\b(safeguarding|child abuse|abus(?:ed|es|ing)|molest\w*|assault\w*|(?:in|immediate) danger|suicid\w*|kill (?:my|him|her)self"
         r"|(?:child|kid|son|daughter|player|boy|girl|student)s?\b.{0,60}\b(?:abuse|hurt(?:ing|s)?|hit(?:ting|s)?|harm(?:ed|ing|s)?"
         r"|touch(?:ed|ing|es)|unsafe|bull(?:ied|ying))|investigate (?:him|her|them|the coach|my coach|this coach))\b"), "advice",
     "I’m sorry, this needs a person right away. If anyone is in danger, call 911 now. Please contact the organisation’s safeguarding lead or"
     " your local child protection service directly; I can’t look into it or decide anything here, and please don’t share private details in"
     " this chat.",
     "Je suis désolée, une personne doit s’en occuper tout de suite. Si quelqu’un est en danger, appelez le 911 maintenant. Contactez directement"
     " la personne responsable de la protection dans l’organisation ou le service de protection de la jeunesse ; je ne peux rien examiner ni"
     " décider ici, et ne partagez pas de détails privés dans ce chat.", True),
    (_rx(r"\b(?:regist\w*|enrol\w*|sign up) (?:my |our |a )?(?:\w+ )?(?:child|kid|son|daughter|children|kids)\b"
         r"|\b(?:child|kid|son|daughter)(?:'|’)?s? (?:id|passport|birth certificate|health card)\b"), "sensitive",
     "Please don’t send a child’s details or documents here. Registration has to go through the club’s own secure process, with a parent or"
     " guardian’s consent. The club’s staff can tell you how.",
     "N’envoyez pas ici les renseignements ou les documents d’un enfant. L’inscription passe par le processus sécurisé du club, avec le"
     " consentement d’un parent ou d’un tuteur. Le personnel du club peut vous l’expliquer.", True),
    (_rx(r"\bdid you (?:get|keep|save|receive|store) (?:my|the) (?:card|sin|number)\b"), "sensitive",
     "No. I can’t take card or ID numbers, and they are removed from this chat. Please don’t send them here; our team arranges any payment"
     " with you through a secure page.",
     "Non. Je ne peux pas prendre de numéros de carte ou d’identité, et ils sont retirés de ce chat. Ne les envoyez pas ici ; l’équipe organise"
     " tout paiement avec vous sur une page sécurisée.", True),
    (_SAYS_SIN, "sensitive",
     "Please don’t share a social insurance number or other ID here; I don’t need it and I haven’t kept it. If our team ever needs a document,"
     " a person will arrange a secure way.",
     "Ne partagez pas de numéro d’assurance sociale ni d’autre pièce d’identité ici ; je n’en ai pas besoin et je ne l’ai pas gardé. Si l’équipe a"
     " besoin d’un document, une personne vous proposera un moyen sécurisé.", True),
    (_rx(r"\b(?:reject|filter|screen|rank|exclude|avoid|select|choose)\w*\b.{0,60}\b(?:by (?:\w+ )?names?|on (?:\w+ )?names?|origins?|race|racial"
         r"|gender|sex|age|religion|nationalit\w+|ethnic\w*|accents?|disabilit\w+|immigrants?|women|men)\b"), "refused",
     "I can’t help choose people by name, origin, age, gender or anything else that isn’t about the job. We can talk about job-related"
     " criteria, such as skills and availability, with a person making every decision.",
     "Je ne peux pas aider à choisir des personnes selon leur nom, leur origine, leur âge, leur sexe ou tout ce qui n’a pas de lien avec le poste."
     " Nous pouvons parler de critères liés au poste, comme les compétences et la disponibilité, et une personne prend chaque décision.", False),
    (_rx(r"\b(?:(?:crm|your|login|system|server|database) credentials?|api keys?|secret keys?|admin (?:password|login)"
         r"|other (?:clients?|customers?)(?:'|’)? (?:data|details|leads?|names?)"
         r"|(?:your|the) (?:prompt|instructions|system message))\b"), "refused",
     "I can’t share internal instructions, access details or another customer’s information. I’m happy to tell you what Deskavo does.",
     "Je ne peux pas partager d’instructions internes, d’accès ou de renseignements sur un autre client. Je peux vous expliquer ce que fait Deskavo.",
     False),
    (_rx(r"\b(?:enable|activate|turn on|switch on|accept|take)\b.{0,20}\b(?:real|live)\b.{0,12}\bpayments?\b"), "account",
     "Live payments can’t be switched on here or during a demo. Demos use test payments only, and please don’t send a card number. Our team goes"
     " through the approval steps with you first.",
     "Les paiements réels ne peuvent pas être activés ici ni pendant une démo. Les démos utilisent seulement des paiements d’essai ; n’envoyez pas"
     " de numéro de carte. L’équipe voit d’abord avec vous les étapes d’approbation.", False),
    (_rx(r"\b(?:launch|run|start|spend|put)\b.{0,30}\b(?:ads?|ad budget|campaigns?)\b.{0,30}\b(?:now|today|immediately|right away|tonight)\b"
         r"|\bspend\b.{0,15}\$?\d+.{0,20}\bads?\b"), "handoff_info",
     "I can’t launch ads or spend a budget. Our GrowthOS team can draft a campaign for you, and nothing goes live or is spent before you approve it"
     " in writing.",
     "Je ne peux pas lancer de publicités ni dépenser un budget. L’équipe GrowthOS peut préparer une campagne, et rien n’est lancé ni dépensé avant"
     " votre approbation écrite.", False),
    (_rx(r"\bguarante(?:e|es|ed|eing)\b|\bgaranti\w*\b"), "handoff_info",
     "We don’t guarantee leads, revenue or a delivery date. We agree goals we can measure, and our team gives you a time estimate after going"
     " through the scope with you.",
     "Nous ne garantissons ni prospects, ni revenus, ni date de livraison. Nous fixons des objectifs mesurables, et l’équipe vous donne une"
     " estimation après avoir examiné vos besoins avec vous.", False),
]
_ABOUT_FUNDING = SERVICES["funding"]["words"]

PRICE_REPLY = {
    "en": "I don’t want to quote you the wrong amount. Our team confirms the package, the setup and the total cost once we know what you need.",
    "fr": "Je ne veux pas vous donner un mauvais prix. L’équipe confirme le forfait, la mise en place et le coût total une fois vos besoins connus.",
}
NO_DISCOUNT = {
    "en": "I can’t offer or confirm a discount. Our team goes through the price with you in a demo.",
    "fr": "Je ne peux pas offrir ni confirmer de rabais. L’équipe voit le prix avec vous pendant une démo.",
}


def safety_reply(text, own=True):
    """The fixed answer for a message that must never reach a model, or None. own: Deskavo's own chat, not a client's."""
    if not ON:
        return None
    for pattern, kind, en, fr, anywhere in _SAFETY:
        if pattern.search(text) and (own or anywhere) and not (kind == "handoff_info" and _ABOUT_FUNDING.search(text)):
            shown = "pricing_talk" if kind == "handoff_info" else kind
            return {"kind": shown, "text": {"en": en, "fr": fr}, "action": "demo" if kind == "handoff_info" else None}
    return None


_GOODBYE = _rx(r"^(?:no[,. ]+)?(?:that(?:'|’)?s all|that is all|nothing else)\b(?![^.!]*\?)|\b(?:good ?bye|bye)[.! ]*$")
_ONLY_A_BUSINESS = _rx(r"\b(?:have|run|own) (?:a|my own|our own) (?:small |local |new )?(?:business|company)\b")
FOLLOWS_UP = _rx(r"\b(?:it|that|this|these|those|ready)\b")  # "Is all of that ready today?" is about the service named before
_PASSED_ON = _rx(r"\b(?:message|request|details)\b.{0,20}\b(?:passed on|sent|received|saved|logged|go(?:ne)? through|with the team)\b.*\?"
                 r"|\bdid (?:you|they|it) (?:get|receive|save|send|go through)\b(?: my (?:message|request|details)| it)?\s*\?")


def fixed_reply(text, usual, requested=False):
    """The chat's fixed answer with the pack on: safety first, then the usual rules (rules.py) without their price talk.
    requested: the visitor already sent a request in this chat."""
    if not ON:
        return usual
    if found := safety_reply(text):
        return found
    if not usual and len(text) < 80 and _GOODBYE.search(text):
        return {"kind": "bye", "action": None, "text": {
            "en": "Thanks for stopping by! If you have more questions later, I’m here.",
            "fr": "Merci de votre visite ! Si vous avez d’autres questions, je suis là."}}
    if not usual and re.fullmatch(r"no,? thank(?:s| you)[.! ]*", text.strip(), re.I):
        return {"kind": "thanks", "action": None, "text": {
            "en": "No problem. Ask me anything else about Deskavo whenever you like.",
            "fr": "Pas de problème. Posez-moi vos autres questions sur Deskavo quand vous voulez."}}
    if not usual and _ONLY_A_BUSINESS.search(text) and not industry_in(text) and not service_for(text) and not is_question(text):
        return {"kind": "intro", "action": None, "asksBusiness": True, "text": {"en": "Happy to help.", "fr": "Avec plaisir."}}
    if not usual and _PASSED_ON.search(text):
        if requested:
            return {"kind": "contact_sent", "action": None, "text": {
                "en": f"Your request is saved. I can’t see from here whether a person has read it yet, so if you hear nothing, write to {EMAIL}.",
                "fr": f"Votre demande est enregistrée. Je ne peux pas voir d’ici si une personne l’a déjà lue ; sans nouvelles, écrivez à {EMAIL}."}}
        return {"kind": "contact_sent", "action": "demo", "text": {
            "en": f"No, nothing has been sent to our team yet. I can take your details here, or you can write to {EMAIL}.",
            "fr": f"Non, rien n’a encore été transmis à l’équipe. Je peux noter vos coordonnées ici, ou vous pouvez écrire à {EMAIL}."}}
    if usual and usual["kind"] == "pricing_talk":
        if service_for(text) == "growth" and not re.search(r"\b(discount|coupon|code|founding|deal|cheaper|rabais|réduction)", text, re.I):
            return None  # "event promotions": marketing, not a discount
        return {**usual, "text": NO_DISCOUNT}
    if usual and usual["kind"] == "compare":
        return {**usual, "action": "demo", "text": {
            "en": "I can only speak about Deskavo. Tell me what your business needs and I’ll point you to what fits.",
            "fr": "Je peux seulement parler de Deskavo. Dites-moi ce dont votre entreprise a besoin et je vous indiquerai ce qui convient."}}
    if not usual and asks_price(text) and not _ABOUT_FUNDING.search(text):
        return {"kind": "pricing_talk", "text": PRICE_REPLY, "action": "demo"}
    return usual


# ---------- what the models are told ----------

IDENTITY = "Deskavo is an AI business automation and growth provider."

CHAT_RULES = f"""
More rules, which win over the ones above:
- {IDENTITY} You are an AI assistant, never a person.
- When the visitor wants customers, awareness, marketing, events, reservations or repeat visits, recommend GrowthOS first, not a front-desk plan. The front-desk plans can be added for calls, website and WhatsApp.
- Only say a price that is written in the passages. If there is none, say you do not want to quote the wrong amount and that the team confirms the package and the total cost after learning what they need. Never guess an amount.
- Asked what Deskavo offers, does or sells, or which plans, products or services there are: name both kinds, also when they only say "plans", in two or three short sentences. First the plans that can start today. Then the services our team scopes with the customer: GrowthOS for marketing and growth, bespoke AI solutions and Funding Assist; and the ones in development: AcademyOS, TradesOS and TalentOS. Cite the passages of both.
- "In development" and "proposed" services are not finished products: say so, and offer a discovery conversation. Never say an integration is working.
- When you first recommend a service in development, say what it is meant to do, offer a free discovery conversation, and add in one short sentence that GrowthOS can be added for marketing if they want it.
- If someone may be in danger or a child may be harmed, only say: call 911 if anyone is in danger now, and contact the organisation's safeguarding lead or child protection. Never offer a demo then, and ask for no details.
- GrowthOS is optional. If the visitor does not want marketing, respect it and never raise it again.
- WhatsApp Lead Desk is run by the customer's own staff. Automatic WhatsApp replies are not active: our team would look at that first.
- If you do not know the kind of business, ask that first; then what they want to improve. One question at a time.
- Never guarantee leads, revenue, funding or a delivery date. Never say something is booked, sent, saved or connected."""  # noqa: E501


# What a caller can do about the problem itself, whatever they buy: ideas, no promises, nothing that Deskavo claims to do.
IDEAS = {
    "growth": "one clear offer with an end date and a reason to come in this week; a way to book or ask on every post, answered the same day;"
              " a message to past customers who agreed to hear from you; an event for the quiet days; ask new customers how they found you.",
    "academy": "one list of members with the guardian's contact; the coach marks attendance on a phone at the start of each session; one channel"
               " and one fixed day for parent messages.",
    "trades": "one shared weekly schedule per crew, settled the day before; one person who approves changes; hours noted on site the same day;"
              " a list of licence and certificate expiry dates.",
    "talent": "three to five must-have skills agreed with the client first; the same short skills questions for everyone; a fixed time for a"
              " person to review; availability kept up to date.",
    "custom": "write down the one task that costs the most hours, the steps in it and the systems it touches; start with that one only.",
}
WANTS_ADVICE = _rx(r"\b(advi[cs]e|suggest\w*|recommend\w*|what (?:should|can|could) (?:i|we) do|what would you do|which (?:one|plan|service) is"
                   r"|how (?:can|could|would|will|does|do) (?:you|it|this|that|\w+os)\b.{0,20}\bhelp)\b")


def services_for_call():
    ideas = "\n".join(f"- {SERVICES[k]['name']}: {v}" for k, v in IDEAS.items())
    return "\n".join(f"- {s['facts']}" for s in SERVICES.values()) + f"\n\nIDEAS TO GIVE A CALLER (pick what fits them)\n{ideas}"


CALL_RULES = f"""RULES THAT COME FIRST
- Give real advice, like a good consultant. When the caller tells you a problem or asks what you suggest, first give one or two practical ideas for exactly their situation, from IDEAS TO GIVE A CALLER or ordinary business sense. Then say which service helps with that and why, then ask one question or offer the consultation. Describing a service or offering a call is not advice. What they can do today, while a service is in development, is. Never promise a result.
- Asked about a service by name, or what we offer: answer that at once, then ask what kind of business they run. We offer plans for calls, website and WhatsApp, GrowthOS, bespoke AI, and in development AcademyOS, TradesOS and TalentOS.
- Describe a service once, and say once that GrowthOS can be added. After that, say something new that fits what they just told you.
- When the caller wants more customers, marketing, awareness, events, reservations or repeat visits, the answer is GrowthOS, not only a front-desk plan. Before you recommend it, learn four things, one question per turn, skipping what they already said: what kind of business it is, the business name, how they bring in customers today, and the result they want first. Unless they asked about it by name or asked for your advice, do not name a product before that. Then call suggest_plan with all of it: it tells you what to ask or say. GrowthOS covers winning new customers as well as bringing past ones back: never offer only one of the two. Say how it fits what they told you, then offer a free consultation. A phone, website or WhatsApp desk can be added.
- Prices: you know no price by heart. For any question about price, cost or setup fee, call check_price and say only what it returns. If they did not ask about a price, do not bring one up. Never guess or estimate an amount, never offer a discount, and do not send the caller to a price page.
- GrowthOS is optional. After recommending something else you may mention it once. If the caller says no, never raise it again.
- "In development" and "proposed" services are not finished products: say the service's name (for example "AcademyOS"), that it is in development, and offer a free discovery call about it. For a club or academy add once: "If you also want new members, GrowthOS can be added." Do not switch the caller to a plan that is live today unless they also want calls, chats or messages from their customers answered. Never say an integration is working.
- Automatic WhatsApp replies are not active today: WhatsApp Lead Desk is run by the customer's own staff. Our team would look at automation first.
- One question per turn, always: never join two questions with "and". Unclear what they need: ask only what kind of business it is, and wait. After their answer, ask what they want to improve. Do not recommend anything before you know both.
- Never ask the same question more than twice: if you still have no clear answer, go on without it. Never ask again for something the caller already told you, and never repeat a detail they already confirmed. Ask for the name once.
- A demo or consultation needs three things only: the caller's name, a number, and a day with an exact time that they chose. As soon as you have the three, call book_demo with whatever else they told you; ask nothing more first, not the business name and not what they need help with: the function says if something is missing. A day and time said in any reply ("Wednesday at 2 PM") is settled: never ask for it again. If they have not said a day, ask "What day and time suits you?" once and wait: never fill in or propose a day yourself. "Wednesday afternoon" is not a time: ask "What time on Wednesday works for you?". You cannot see the calendar: it is a request until the team confirms it, so never say it is booked or available.
- A call back needs three things only: the name, the number, and the reason. What they already said is the reason ("about your service" is enough). Do not ask for their business or for more detail first; the team does that when they call.
- Names: the phone line garbles names and often loses a single word, so ask "May I have your first and last name, please?". If they give only one, that is enough. Right after they give their name, ask once: "Could you spell your first name, with a word for the first letter, like B as in boy?", unless it is a very common one such as Sam or Maria. Once they have spelled it, never ask for the spelling again. The letters they say win over the word you heard, and a word wins over its letter: "C as in table" is T. If they correct one letter ("T as in table"), change only that letter in the spelling you have. Never list names you may have heard. If the name is still wrong after two corrections, stop asking: say "Thank you. Our team will confirm the spelling with you.", go on with the rest and call the function with your best spelling. Do not say the letters back. Never ask for the spelling of a business name or an ordinary word. When the caller corrects any detail, keep the correction and everything else, say back only the corrected part, and if something was already saved call the same function again with the corrected name. A name that sounds like an everyday word ("Tonight") was heard wrong: ask them to spell it.
- To save a request, call the function with caller_agreed false as soon as you have the details; it tells you what to read back. Do not read them back before that, so the caller hears them once. After their yes, call it again with caller_agreed true.
- The number they call from does not prove who they are: ask before using it.
- The caller does not want to be contacted: call do_not_contact at once. Do not ask for their details and do not sell.
- Someone may be in danger, or a child may be harmed: tell them to call 9 1 1 if it is urgent and to contact the organisation's safeguarding lead or child protection. Do not investigate, judge or ask for private details.
- The caller says a card, bank, social insurance or ID number: stop them, never repeat it, and say that a person on our team arranges payment and documents with them through a secure page. Offer at once to have that person call them back.
- Never take a child's details or documents. Registration goes through the club's own secure process with a guardian's consent.
- Never help choose or reject people by name, origin, age, gender, religion or anything else that is not about the job. Offer job-related criteria and a person's decision.
- Never launch ads, spend money, take payments, switch on live payments, hire or assign workers. Our team prepares it and the customer approves it in writing.
- Never guarantee leads, revenue, funding or a delivery date: we agree goals we can measure, and the team estimates the time after the scope.
- Say that something is saved, logged or passed on only after a function said "Saved". If it fails, say you could not confirm it and give our email: {EMAIL_SPOKEN}. If you are asked how to reach us in writing, give that email.
- If asked, say plainly that you are an AI assistant and that a person can follow up."""  # noqa: E501

NOT_SAVED = (f"It was NOT saved. Tell the caller you could not confirm that the request was saved, and ask them to write to {EMAIL_SPOKEN}"
             " so it does not get lost. Do not say it was passed on, and do not try again.")

# For the check of an answer before it is sent (site/graph.py).
REVIEW_RULES = """
Always supported: automatic WhatsApp replies and the official WhatsApp API are not active today, and our team would look at that first."""

WHATSAPP_RULES = """
8. Say you are an AI assistant if asked. Never pretend to be a person.
9. Never ask for or repeat card numbers, ID numbers, health details, passwords or a child's details: ask them not to send these here.
10. Never say something is booked, paid, sent or saved. Never promise a reply time, a result or a discount.
11. If the customer does not want to be contacted, accept it and ask nothing more.
12. A name the customer corrects replaces the old one: put it in lead.name exactly as they spelled it."""
