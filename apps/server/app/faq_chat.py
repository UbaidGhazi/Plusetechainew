"""Answers for the chat widget and the keypad receptionist: a business's approved FAQs, word for word. Questions about
prices, availability or advice always go to a person."""

import re

NEVER_ANSWER = re.compile(
    r"\b(price|prices|pricing|cost|costs|how much|fee|fees|quote|discount|availab\w*|free on|open slots?|book me|reserve|advice|advise"
    r"|recommend|should i|invest\w*|mortgage|legal|lawyer)\b", re.I | re.A)
_STOP = set("what your have does with about there when where which that this from they will would could should anything please tell know"
            " want".split())


def _words(text):
    return [w for w in re.split(r"[^a-z0-9]+", text.lower()) if len(w) > 3 and w not in _STOP]


def match_faq(message, faqs):
    """The approved answer whose question shares the most meaningful words with the message, or None for a person."""
    asked = set(_words(message))
    if NEVER_ANSWER.search(message) or not asked:
        return None
    scores = [sum(w in asked for w in _words(f["question"])) for f in faqs]
    best = max(scores, default=0)
    return faqs[scores.index(best)]["answer"] if best else None


async def answer_faq(message, faqs):
    """The default answer service. An AI can take its place in Settings.faq_answer; raising means the service is down."""
    return match_faq(message, faqs)


async def live_faqs(db, business_id):
    return await db.query(
        """select question, answer from faqs
            where faq_set_id = (select id from faq_sets where business_id = $1 order by version desc limit 1) order by position""",
        [business_id])


def chat_greeting(business_name):
    return (f"Hi! I'm the AI assistant for {business_name}. I can answer common questions from approved answers."
            " For anything else, I'll pass you to a person.")
