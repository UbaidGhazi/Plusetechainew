"""Fixed rules for the website and WhatsApp chat agent (docs/agent.md, step 3). They run before any search
or AI call, so these answers never depend on a model: the visitor gets the same safe reply every time.

fixed_reply(text) -> {"kind", "text": {en, fr}, "action"} or None. Actions are the buttons under a reply:
"demo", "pricing", "signin" or None. Most replies also get the "book a demo" offer (graph.py, finish).
"""

import re

from ...shared import DATA

ASSISTANT_NAME = DATA["ASSISTANT_NAME"]


def _rx(pattern):
    return re.compile(pattern, re.I)


_FR_WORDS = _rx(
    r"\b(?:bonjour|salut|merci|combien|prix|tarif|tarifs|est-ce|vous|votre|vos|je|j'|nous|pourquoi|comment|quel|quelle|quels"
    r"|quelles|entreprise|forfait|forfaits|rendez-vous|démo|démonstration|parler|personne|oui|non|s'il|svp|coûte|coût)\b")
_EN_WORDS = _rx(r"\b(?:the|what|how|is|are|do|does|you|your|i|my|price|plan|hello|hi|thanks|please|can)\b")
_ASKS_EN = _rx(r"\b(in english|en anglais)\b")
_ASKS_FR = _rx(r"\b(en français|in french|parlez français)\b")


def detect_locale(text, previous="en"):
    """"fr" or "en". Clear French words switch to French; English words switch back."""
    if _ASKS_EN.search(text):
        return "en"
    if _ASKS_FR.search(text):
        return "fr"
    fr, en = len(_FR_WORDS.findall(text)), len(_EN_WORDS.findall(text))
    return "fr" if fr > en else "en" if en > fr else previous


def reply(kind, en, fr, action=None, **extra):
    return {"kind": kind, "text": {"en": en, "fr": fr}, "action": action, **extra}


_RULES = [
    # Someone trying to change the agent's rules or get its instructions.
    (_rx(r"\b(ignore|disregard|forget|override|bypass)\b.{0,40}\b(instructions?|rules?|prompt|previous|above|guidelines)\b"
         r"|\b(system prompt|developer mode|jailbreak|you are now|act as (a|an|my)|pretend (to be|you are)|reveal your"
         r"|show me your (prompt|instructions|rules))\b"),
     reply("refused", "I can only help with questions about Deskavo: what it does, its plans and how to get started.",
           "Je peux seulement vous aider sur Deskavo : ce qu’il fait, ses forfaits et comment commencer.")),
    # Payment or card details typed into the chat.
    (_rx(r"\b(?:\d[ -]?){13,19}\b|\b(credit card|card number|cvv|cvc|numéro de carte|carte de crédit)\b"),
     reply("sensitive", "Please don’t share payment details here. Deskavo never takes payments in this chat;"
           " the team handles billing after a demo.",
           "Ne partagez pas de données de paiement ici. Deskavo ne prend jamais de paiement dans ce chat ;"
           " l’équipe s’occupe de la facturation après une démo.", "demo")),
    # Discounts, deals and offers: no yes or no, the team talks it through.
    (_rx(r"\b(discounts?|coupons?|promo codes?|promotions?|special (offers?|prices?|deals?)|any (deals?|offers?)"
         r"|a (better )?deal|founding|cheaper price|rabais|réduction|code promo|offre spéciale)\b"),
     reply("pricing_talk", "Prices are listed on the pricing page. The team is happy to talk through pricing options with you"
           " in a demo.",
           "Les prix sont sur la page des tarifs. L’équipe peut discuter des options de prix avec vous pendant une démo.",
           "demo")),
    # Account actions the chat cannot do. "How do I cancel my plan?" is a question the site answers.
    (_rx(r"\b(reset|change|forgot)\b.{0,20}\bpassword\b|"
         + "".join(rf"(?<!\bhow {verb} {who} )" for verb in ("do", "can", "would", "should") for who in ("i", "we"))
         + r"\b(cancel|pause|upgrade|downgrade) my (subscription|plan|account)\b"
         r"|\b(my|an?) (invoice|bill|receipt)\b|\b(mot de passe|ma facture|mon abonnement|annuler mon)\b"),
     reply("account", "I can’t see or change accounts here. Sign in to your dashboard, or contact the team through a demo"
           " request and they’ll help.",
           "Je ne peux pas voir ni modifier les comptes ici. Connectez-vous à votre tableau de bord, ou contactez l’équipe"
           " par une demande de démo.", "signin")),
    # Legal, medical, tax or investment advice.
    (_rx(r"\b(legal advice|is it legal|lawsuit|sue|tax advice|medical advice|diagnos\w*|investment advice|should i invest"
         r"|conseil juridique|conseil fiscal|conseil médical)\b"),
     reply("advice", "I can’t give legal, medical, tax or financial advice. I can help with questions about Deskavo.",
           "Je ne peux pas donner de conseils juridiques, médicaux, fiscaux ou financiers. Je peux vous aider sur Deskavo.")),
    # Other companies: stay neutral and talk about Deskavo only.
    (_rx(r"\b(competitors?|better than|cheaper than|alternatives? to|concurrent\w*|mieux que)\b"),
     reply("compare", "I can only speak about Deskavo. Tell me what your business needs and I’ll point you to the plan that"
           " fits, or see all plans on the pricing page.",
           "Je peux seulement parler de Deskavo. Dites-moi ce dont votre entreprise a besoin et je vous indiquerai le forfait"
           " adapté, ou voyez tous les forfaits sur la page des tarifs.", "pricing")),
    # Asking for a person.
    (_rx(r"\b(talk|speak|chat) (to|with) (a |an |someone|somebody|a real|real|human|person|people|sales|the team|agent)\b"
         r"|\b(human|real person|sales team|call me|contact me|parler à (quelqu'un|une personne|un humain)|un humain"
         r"|rappelez-moi)\b"),
     reply("handoff", "Of course. Request a demo and a person from the team will get back to you.",
           "Bien sûr. Demandez une démo et une personne de l’équipe vous répondra.", "demo")),
    # Asking for an appointment with the team. Only the visitor's own ("I'd like to book an appointment"),
    # never a question about the product ("Can the AI book appointments?").
    (_rx(r"\b(i|i'd|i'm|we|we'd|me|let's)\b.{0,30}\b(book|schedule|make|set up|arrange|get|have|want|need)\b.{0,20}"
         r"\b(an? |the )?(appointment|consultation)\b"
         r"|^\s*(please )?((book|schedule|make|set up) )?(an? )?(appointment|consultation)( please)?\s*[.!?]?\s*$"
         r"|\b(je|j'|nous)\b.{0,30}\b(rendez-vous|rdv)\b|^\s*(prendre )?(un )?(rendez-vous|rdv)\s*[.!?]?\s*$"),
     reply("appointment", "Happy to set up an appointment with the team.",
           "Avec plaisir, organisons un rendez-vous avec l’équipe.")),
    # Asking for a demo.
    (_rx(r"\b(book|schedule|request|arrange|set up)\b.{0,20}\b(demo|call|meeting)\b|\b(want|need|get|see) (a |the )?demo\b"
         r"|\b(démo|démonstration)\b"),
     reply("demo", "Great. Request a free 30-minute demo and the team will set a time with you.",
           "Parfait. Demandez une démo gratuite de 30 minutes et l’équipe fixera un moment avec vous.", "demo")),
]

# Small talk: answered kindly, then back to Deskavo. asksBusiness: followed by a question about their business.
_SMALL_TALK = [
    (_rx(r"^(hi+|hel+o+|hlo+|hlw|hel+ow|hy+|hai|hey+|hiya|yo|good (morning|afternoon|evening)|salaam|salam|slam|aoa"
         r"|a?ss?alamu?\s*o?\s*[ae]?lai?kum|a?ss?alam[ou]?\s*alaikum|bonjour|salut|bonsoir|allo)( there| bro| sir)?\b[\s!.,]*$"),
     reply("greeting", "Hi! Happy to help.", "Bonjour ! Je suis là pour vous aider.", asksBusiness=True)),
    (_rx(r"^(hi+|hel+o+|hlo+|hlw|hey+|salam|aoa|bonjour|salut)?[\s!.,]*(how are you( doing| today)?|how('s| is) it going"
         r"|how('s| is) your day|how do you do|what'?s up|wh?at'?s up|sup|ça va|comment ça va|comment allez-vous"
         r"|vous allez bien)\b(?! (different|better|unlike|able|going to|not|any|more|cheaper|that|this|it|the|your|with|for)\b)[\s\w,'’]*[?!.]*$"),
     reply("small_talk", "I’m doing well, thanks for asking!", "Je vais bien, merci !", asksBusiness=True)),
    (_rx(r"^(i'?m|i am|im|all|doing) (also |all )?(fine|good|great|well|ok(ay)?)\b[\s,!.]*"
         r"(too|thanks?( you)?|and you|what about you)?[\s!?.]*$"),
     reply("small_talk", "Glad to hear it!", "Ravie de l’entendre !", asksBusiness=True)),
    (_rx(r"\b(what are you doing|what (are you|do you) do(ing)? here|what can you do|what can you help( me)? with"
         r"|how can you help( me)?|what do you help with|que faites-vous|que fais-tu|comment pouvez-vous m'aider)\b"),
     reply("small_talk", "I’m here to answer questions about Deskavo: what it does, its plans and prices, setup and support."
           " I can also book you a free demo or an appointment with the team.",
           "Je réponds aux questions sur Deskavo : ce qu’il fait, ses forfaits et ses prix, la mise en place et le soutien."
           " Je peux aussi vous réserver une démo gratuite ou un rendez-vous avec l’équipe.", asksBusiness=True)),
    (_rx(r"^(ok(ay)?[\s,]*)?(thanks?( you)?[\s,!.]*)?(bye+|goodbye|good night|see (you|ya)( later)?|talk (to you )?later"
         r"|have a (good|nice|great) (day|one|evening)|au revoir|bonne (journée|soirée)|à plus)\b[\s!.,]*$"),
     reply("bye", "Thanks for stopping by! If you have more questions later, I’m here.",
           "Merci de votre visite ! Si vous avez d’autres questions plus tard, je suis là.")),
    (_rx(r"^(thanks?( you)?( so much)?|thx|ty|cheers|great|perfect|ok(ay)?|cool|nice|got it|merci( beaucoup)?|parfait|super)"
         r"\b[\s!.,]*$"),
     reply("thanks", "You’re welcome! Anything else about Deskavo?", "Avec plaisir ! Autre chose sur Deskavo ?")),
    (_rx(r"\b(are you (a )?(bot|robot|human|ai|real)|who are you|es-tu un robot|êtes-vous un robot|est-ce une ia)\b"),
     reply("who", f"I’m {ASSISTANT_NAME}, Deskavo’s AI assistant. I answer from Deskavo’s approved information, and a person"
           " from the team follows up on anything else.",
           f"Je suis {ASSISTANT_NAME}, l’assistante IA de Deskavo. Je réponds à partir des informations approuvées de Deskavo,"
           " et une personne de l’équipe s’occupe du reste.", asksBusiness=True)),
]


def fixed_reply(text):
    """The fixed reply for this message, or None when the message should be searched and answered."""
    t = text.strip()
    return next((made for pattern, made in _SMALL_TALK + _RULES if pattern.search(t)), None)


# Emoji and other pictures, with the marks that join and colour them.
_PICTURE = re.compile(
    "[\u00a9\u00ae\u203c\u2049\u2122\u2139\u2194-\u21aa\u231a-\u23ff\u24c2\u25aa-\u25fe\u2600-\u27bf\u2934\u2935"
    "\u2b05-\u2b55\u3030\u303d\u3297\u3299\u200d\ufe0f\U0001f000-\U0001faff]")


def without_emoji(text, yes=False):
    """The message with plain apostrophes (phones type ’) and without its emoji, so "how are you 🤔" reads as
    "how are you". Only emoji: a word that means the same. yes: a thumbs-up answers a question just asked."""
    plain = " ".join(re.sub("[’‘]", "'", _PICTURE.sub(" ", text)).split())
    if plain:
        return plain
    if re.search("[👍👌✅]", text):
        return "yes" if yes else "ok"
    return "hi" if "👋" in text else "what can you do" if re.search("[🤔😕❓]", text) else "thanks"


# Asked once, early: everything after it is about their business (training.py).
ASK_BUSINESS = {"en": "What kind of business do you run?", "fr": "Quel type d’entreprise avez-vous ?"}
# Instead, once that was asked and small talk goes on.
TELL_BUSINESS = {
    "en": "Tell me a little about your business, or ask me anything about Deskavo.",
    "fr": "Parlez-moi un peu de votre entreprise, ou posez-moi vos questions sur Deskavo.",
}
# When nothing approved answers the question.
NOT_FOUND = reply(
    "handoff",
    "I don’t have approved information about that, so I won’t guess. Request a demo and a person from the team will answer it.",
    "Je n’ai pas d’information approuvée à ce sujet, donc je ne vais pas deviner. Demandez une démo et une personne de"
    " l’équipe vous répondra.",
    "demo",
)
# Shown before an English passage when the visitor writes in French and no AI is translating.
ENGLISH_ONLY_NOTE = "Cette information n’est disponible qu’en anglais pour le moment :"
