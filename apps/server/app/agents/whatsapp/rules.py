"""The WhatsApp agent without AI: it takes the customer's request and name for the team and says a person will reply.
It runs when AI is off or fails, and at the monthly limit, so a customer always gets an answer and the business always
gets the lead. agent.py has the same turn shape and falls back to this.

turn(incoming) -> {
  replies   messages to send, in order (may be empty)
  source    how it answered, kept on each reply: collect, handoff, limit, media
  language  en | fr
  state     the conversation's memory for next time
  lead      what to save on the lead: name, request, append, nextAction (all optional)
  aiReply   True when it counts against the AI reply cap (never here)
}
"""

import re
from dataclasses import dataclass, field

TEXT = {
    "en": {
        "ask_name": "Thanks for your message! I’ll pass it to the team. What name should they use?",
        "thanks": "Thanks{name}. The team will reply here as soon as they can.",
        "added": "Got it, I’ve added that for the team.",
        "limit": "Thanks for your message. The team will reply here as soon as they can.",
        "media": "Thanks! I can only read text and voice notes. Could you type your question?",
        "voice_later": "Sorry, I can’t listen to voice notes right now. Could you type your question?",
        "voice_long": "Thanks! That voice note is a bit long for me. Could you send a shorter one (under 2 minutes) or type your question?",
        "voice_unclear": "Sorry, I couldn’t make out that voice note. Could you say it again or type your question?",
    },
    "fr": {
        "ask_name": "Merci pour votre message ! Je le transmets à l’équipe. À quel nom ?",
        "thanks": "Merci{name}. L’équipe vous répondra ici dès que possible.",
        "added": "C’est noté, je l’ai ajouté pour l’équipe.",
        "limit": "Merci pour votre message. L’équipe vous répondra ici dès que possible.",
        "media": "Merci ! Je ne lis que le texte et les messages vocaux. Pouvez-vous écrire votre question ?",
        "voice_later": "Désolé, je ne peux pas écouter les messages vocaux pour le moment. Pouvez-vous écrire votre question ?",
        "voice_long": "Merci ! Ce message vocal est un peu long pour moi. "
                      "Pouvez-vous en envoyer un plus court (moins de 2 minutes) ou écrire votre question ?",
        "voice_unclear": "Désolé, je n’ai pas bien compris ce message vocal. Pouvez-vous le répéter ou écrire votre question ?",
    },
}

_FRENCH = re.compile(
    r"\b(bonjour|bonsoir|salut|merci|oui|non|je|vous|est-ce|pourquoi|combien|quand|rendez-vous|s'il|svp|madame|monsieur"
    r"|nettoyage|prix|demain|aujourd'hui)\b", re.I)


@dataclass
class Incoming:
    """One turn of a customer: the messages they sent together."""

    parts: list  # {"kind": "text" | "voice" | "other", "text"?, "language"?, "voice"?: "too_long" | "unclear" | "unheard"}
    business: dict = field(default_factory=dict)  # {id, name}
    state: dict = field(default_factory=dict)
    language: str = "en"
    history: list = field(default_factory=list)  # the chat so far: [{from, text}]
    push_name: str | None = None  # their name on WhatsApp
    limited: bool = False  # over a limit, or staff answer this number: only say that the team will reply

    @property
    def text(self):
        """Typed words and voice notes alike."""
        return "\n".join(p["text"].strip() for p in self.parts if (p.get("text") or "").strip())

    def spoken_language(self, text):
        heard = next((p["language"] for p in self.parts if p.get("language")), None)
        return heard or guess_language(text, self.language or "en")


def guess_language(text, fallback="en"):
    """A light guess: French words win, otherwise English."""
    return fallback if not text else "fr" if _FRENCH.search(text) else "en"


def name_from(text):
    """A name from a short reply like "Dana", "I'm Dana Lee", "c'est Dana"."""
    t = re.sub(r"^(hi|hello|hey|bonjour|salut)[,!.\s]+", "", str(text or "").strip(), flags=re.I)
    t = re.sub(r"^(my name is|my name's|i am|i'm|it's|this is|je m'appelle|je suis|c'est|moi c'est)\s+", "", t, flags=re.I)
    t = re.sub(r"[.!?]+$", "", t).strip()
    if not t or len(t) > 60 or len(t.split()) > 4 or re.search(r"\d|@", t):
        return None
    return re.sub(r"(^|[\s-])([^\W\d_])", lambda m: m[1] + m[2].upper(), t)


def thanks(language, name, texts=TEXT):
    return texts[language]["thanks"].format(name=f", {name}" if name else "")


def turn(incoming: Incoming):
    state, text = dict(incoming.state), incoming.text
    language = incoming.spoken_language(text)
    t = TEXT[language]

    def answer(source, *replies, **lead):
        return {"replies": list(replies), "source": source, "language": language, "state": state, "lead": lead, "aiReply": False}

    if incoming.limited:
        said = {"append": text} if text else {}
        if state.get("limitNoticed"):
            return answer("limit", **said)
        state["limitNoticed"] = True
        return answer("limit", t["limit"], nextAction="Reply on WhatsApp", **said, **({"request": text} if text else {}))
    if not text:
        voice = next((p for p in incoming.parts if p["kind"] == "voice"), None)
        if not voice:
            return answer("media", t["media"])
        return answer("media", t[{"too_long": "voice_long", "unclear": "voice_unclear"}.get(voice.get("voice"), "voice_later")])

    if state.get("step") == "ask_name":
        state["step"] = "done"
        name = name_from(text)
        return answer("collect", thanks(language, name), **({"name": name} if name else {"append": text}))
    if state.get("step") == "done":
        return answer("collect", t["added"], append=text)

    # First message: it is the request. Ask for a name unless WhatsApp already gave one.
    if incoming.push_name:
        state["step"] = "done"
        return answer("handoff", thanks(language, incoming.push_name.split()[0]), name=incoming.push_name, request=text,
                      nextAction="Reply on WhatsApp")
    state["step"] = "ask_name"
    return answer("handoff", t["ask_name"], request=text, nextAction="Reply on WhatsApp")
