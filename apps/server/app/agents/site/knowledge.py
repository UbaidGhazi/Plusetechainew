"""What the chat and phone agents know (migration 013, docs/agent.md step 2).

draft    a new version of a business's knowledge: passages split, embedded and stored. Never searched.
publish  an admin approves a draft: it becomes the one published version; the old one is retired.
search   the published version only, filtered by business in SQL: vector search and word search, merged by rank
         (reciprocal rank fusion), so a passage found by both comes first.

Text that must never reach visitors is refused when a draft is made, not only when answering: the private founding
offer and anything that looks like a secret.
"""

import asyncio
import json
import re
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints, TypeAdapter, ValidationError

from ...activity import log_activity
from ...background import error_code, log
from ...shared import DATA
from ..models import words

MAX_PART_CHARS = 900
CANDIDATES = 20  # per search method, before merging
RRF_K = 60
TITLE_BONUS = 0.02  # when the question names a passage's title ("Website Lead Desk"), that passage leads

# Text the agent must never know. Matches stay out of every draft.
NEVER_IN_KNOWLEDGE = [
    ("the private founding offer", re.compile(r"C\$\s?50(?![0-9])|founding", re.I)),
    # The site says staff sign in "with a 6-digit code as well as a password": only a value is refused.
    ("something that looks like a secret", re.compile(
        r"\b(api[_ -]?key|secret key|client secret|private key|bearer\s+\S)|\b(password|secret|token)\s*[:=]", re.I)),
]

_STOP = set("""a an and are as at be by can do does for from has have how i in is it its me my of on or our so that the their them
there this to us was we what when where which who why will with you your""".split())

# A price question also searches for the words every plan passage uses for its price, so plans come before general
# answers that only share the product's name. A question about going over an allowance likewise.
_PRICE_QUESTION = re.compile(r"\b(price|prices|pricing|priced|cost|costs|how much|fee|fees|charge|charges|expensive|cheap|cheaper"
                             r"|cheapest|affordable|monthly rate)\b", re.I)
_LIMIT_QUESTION = re.compile(r"\b(go over|run out|exceed\w*|over (my|the|our) (minutes|chats|limit|allowance)"
                             r"|reach (the|my|our) limit)\b", re.I)
_OVERVIEW_QUESTION = re.compile(
    r"\b(what (do|does|can) (you|deskavo|it) (offer|do|sell|provide)|what (is|are) (deskavo|you)"
    r"|tell me (more )?about (deskavo|you|your (company|business|services|products))|your (services|products)"
    r"|what you (do|offer))\b", re.I)
# Words a title shares with every price question; naming them does not name a plan.
_PRICE_WORDS = {"price", "pricing", "cost", "fee", "plan", "month"}
_MONEY_TITLE = {"price", "pricing", "cost", "fee"}
# Words many plan names share; they do not name one product.
_GENERIC_NAME = {"ai", "lead", "desk", "studio", "assistant", "unified"}
# Words that only ask ("tell me about", "how much"): they add nothing to what is asked about.
_ASK_WORDS = {"much", "tell", "about", "explain", "describe", "know", "more", "please", "deskavo"}


def _short(most):
    return Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=most)]


class Item(BaseModel):
    source: Annotated[str, Field(min_length=1, max_length=100)]
    kind: Literal["plan", "about", "faq", "page", "policy"]
    title: _short(200)
    text: _short(20_000)
    url: Annotated[str, StringConstraints(pattern=r"^/[A-Za-z0-9/_#?=&.-]*$")] | None = None
    locale: Literal["en", "fr"] = "en"


_ITEMS = TypeAdapter(Annotated[list[Item], Field(min_length=1, max_length=500)])


class KnowledgeError(Exception):
    """code: invalid | refused | not_found | not_draft; the message is for the admin."""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def split_text(text, most=MAX_PART_CHARS):
    """Splits long text at sentence ends into parts of at most `most` characters."""
    parts, current = [], ""
    for s in re.findall(r"[^.!?]+[.!?]+(?:\s|$)|[^.!?]+$", " ".join(text.split())) or [text]:
        if current and len(current + s) > most:
            parts.append(current.strip())
            current = ""
        current += s
    if current.strip():
        parts.append(current.strip())
    return [p[i:i + most] for p in parts for i in range(0, len(p), most)]


def deskavo_items(extra=()):
    """Deskavo's own knowledge: the site's facts, plus approved extra answers ({question, answer, url?})."""
    return DATA["SITE_KNOWLEDGE_ITEMS"] + [
        {"source": f"custom:{i}", "kind": "faq", "title": f["question"], "text": f"{f['question']} {f['answer']}", "url": f.get("url")}
        for i, f in enumerate(extra, 1)]


def custom_answers(passages):
    """The admin-added answers of a version (sources custom:N), put back together from their parts."""
    found = {}
    for p in sorted(passages, key=lambda p: p["part"]):
        if p["source"].startswith("custom:") and p["locale"] == "en":
            found.setdefault(p["source"], []).append(p)
    out = []
    for source in sorted(found, key=lambda s: int(s.split(":")[1])):
        first = found[source][0]
        text = " ".join(p["body"] for p in found[source])
        out.append({"question": first["title"], "answer": text.removeprefix(first["title"]).strip(), "url": first["url"]})
    return out


def _expand(text):
    return (text + (" price month" if _PRICE_QUESTION.search(text) else "")
            + (" limit allowance" if _LIMIT_QUESTION.search(text) else ""))


def _word_query(text):
    """A Postgres word query that also matches longer forms ("plan" finds "plans")."""
    found = list(dict.fromkeys(w for w in words(text) if w not in _STOP and len(w) > 1))[:12]
    return " | ".join(f"{w}:*" for w in found)


class Knowledge:
    def __init__(self, db, embeddings):
        self.db, self.embeddings = db, embeddings

    async def published(self, business_id):
        """The published version of a business's knowledge, or None."""
        rows = await self.db.query(
            """select version, embedding_model as "embeddingModel", passages, approved_at as "approvedAt"
                 from agent_knowledge_versions where business_id = $1 and status = 'published'""", [business_id])
        return rows[0] if rows else None

    async def versions(self, business_id):
        """Every version, newest first."""
        return await self.db.query(
            """select v.version, v.status, v.embedding_model as "embeddingModel", v.passages, v.created_at as "createdAt",
                      v.approved_at as "approvedAt", u.name as "approvedBy"
                 from agent_knowledge_versions v left join users u on u.id = v.approved_by
                where v.business_id = $1 order by v.version desc""", [business_id])

    async def passages(self, business_id, version):
        """The passages of one version, in a stable order."""
        return await self.db.query(
            """select source, kind, locale, title, body, url, part from agent_passages
                where business_id = $1 and version = $2 order by source, locale, part""", [business_id, version])

    async def draft(self, business_id, items, actor_id=None):
        """Makes a new draft; an older unpublished one is replaced. Raises KnowledgeError with a readable message."""
        try:
            items = _ITEMS.validate_python(items)
        except ValidationError:
            raise KnowledgeError("invalid", "The knowledge items are not valid.") from None
        seen = set()
        for item in items:
            if (item.source, item.locale) in seen:
                raise KnowledgeError("invalid", f'"{item.source}" appears twice.')
            seen.add((item.source, item.locale))
            for what, pattern in NEVER_IN_KNOWLEDGE:
                if pattern.search(f"{item.title} {item.text}"):
                    raise KnowledgeError("refused", f'"{item.source}" contains {what}, which the agent must never know.')

        rows = [{**item.model_dump(exclude={"text"}), "body": body, "part": i}
                for item in items for i, body in enumerate(split_text(item.text), 1)]
        # Before the transaction: an AI call must never hold the database.
        vectors = await self.embeddings.embed_documents([f"{r['title']}\n{r['body']}" for r in rows])
        for r, v in zip(rows, vectors, strict=True):
            r["embedding"] = json.dumps(v)

        async with self.db.transaction() as tx:
            await tx.query("delete from agent_knowledge_versions where business_id = $1 and status = 'draft'", [business_id])
            [made] = await tx.query(
                """insert into agent_knowledge_versions (business_id, version, status, embedding_model, passages, created_by)
                   select $1::uuid, coalesce(max(version), 0) + 1, 'draft', $2, $3, $4::uuid
                     from agent_knowledge_versions where business_id = $1::uuid
                   returning version, passages""", [business_id, self.embeddings.name, len(rows), actor_id])
            await tx.query(
                """insert into agent_passages (business_id, version, source, kind, locale, title, body, url, part, embedding)
                   select $1, $2, source, kind, locale, title, body, url, part, embedding::vector
                     from jsonb_to_recordset($3::jsonb)
                       as r(source text, kind text, locale text, title text, body text, url text, part int, embedding text)""",
                [business_id, made["version"], json.dumps(rows)])
        return made

    async def publish(self, business_id, version, actor_id=None):
        """An admin approves a draft."""
        async with self.db.transaction() as tx:
            rows = await tx.query("select status from agent_knowledge_versions where business_id = $1 and version = $2 for update",
                                  [business_id, version])
            if not rows:
                raise KnowledgeError("not_found", "That knowledge version does not exist.")
            if rows[0]["status"] != "draft":
                raise KnowledgeError("not_draft", "Only a draft can be approved.")
            await tx.query("update agent_knowledge_versions set status = 'retired' where business_id = $1 and status = 'published'",
                           [business_id])
            await tx.query("""update agent_knowledge_versions set status = 'published', approved_by = $3, approved_at = now()
                               where business_id = $1 and version = $2""", [business_id, version, actor_id])
            await log_activity(tx, "agent.knowledge_published", business_id, actor_id=actor_id, entity_type="business", version=version)
        return {"version": version}

    async def _vector(self, text):
        try:
            return await self.embeddings.embed_query(text)
        except Exception as err:  # the word searches answer alone
            log.warning("knowledge: question not embedded (%s)", error_code(err))
            return None

    async def search(self, business_id, query, locale="en", limit=5):
        """The best passages for a question, from the business's published knowledge only, best first:
        {source, kind, title, body, url, distance, wordMatch, score}.

        If the published passages were embedded with other embeddings (the AI switch changed), word search alone
        answers until the knowledge is approved again.
        """
        if not query.strip():
            return []
        # The question is embedded while the published version is looked up; then the searches go out together.
        live, vector = await asyncio.gather(self.published(business_id), self._vector(_expand(query)))
        if not live:
            return []
        found = "select id, source, kind, title, body, url"
        scope = "from agent_passages where business_id = $1 and version = $2 and locale in ($3, 'en')"
        params = [business_id, live["version"], locale]
        by_vector, by_words, by_title = None, None, None
        reads = []
        if vector and live["embeddingModel"] == self.embeddings.name:
            by_vector = len(reads)
            reads.append((f"{found}, embedding <=> $4 as distance {scope} order by embedding <=> $4 limit {CANDIDATES}",
                          [*params, json.dumps(vector)]))
        if asked_for := _word_query(_expand(query)):
            by_words = len(reads)
            # Rank normalisation 2: divided by length, so a short passage about one thing beats a long list.
            reads.append((f"""{found}, ts_rank(words, to_tsquery('simple', $4), 2) as rank {scope}
                              and words @@ to_tsquery('simple', $4) order by rank desc limit {CANDIDATES}""", [*params, asked_for]))
        if named := _word_query(query):
            by_title = len(reads)
            reads.append((f"""{found} {scope} and to_tsvector('simple', title) @@ to_tsquery('simple', $4)
                              order by ts_rank(to_tsvector('simple', title), to_tsquery('simple', $4), 2) desc, length(title)
                              limit {CANDIDATES}""", [*params, named]))
        lists = await self.db.together(reads) if reads else []

        merged = {}
        # The third list: passages whose title the question names, closest title first. Without it, longer passages that
        # repeat a plan's name can push the plan out of both other lists.
        for which in (by_vector, by_words, by_title):
            for i, r in enumerate(lists[which] if which is not None else []):
                m = merged.setdefault(r["id"], {**{k: r[k] for k in ("source", "kind", "title", "body", "url")},
                                                "distance": None, "wordMatch": False, "score": 0})
                m["score"] += 1 / (RRF_K + i + 1)
                if which == by_vector:
                    m["distance"] = float(r["distance"])
                else:
                    m["wordMatch"] = True
        _rank(query, merged.values())
        return sorted(merged.values(), key=lambda m: -m["score"])[:limit]


def _rank(query, passages):
    """Adds to the scores how well each title is named by the question, in its own words (not the price expansion)."""
    asked = list(dict.fromkeys(words(query)))
    price, limits = _PRICE_QUESTION.search(query), _LIMIT_QUESTION.search(query)
    overview = _OVERVIEW_QUESTION.search(query)
    names_a_title = False
    for m in passages:
        title = list(dict.fromkeys(w for w in words(m["title"]) if w not in _STOP))
        # A product page passage ("AI Receptionist: Can it book appointments?") counts as named only when the question
        # names that product by its own word ("WhatsApp", not "AI" or "lead desk"); otherwise the general answer leads.
        other_product = m["source"].startswith("product:") and not any(
            w in asked for w in words(m["title"].split(":")[0]) if w not in _STOP and w not in _GENERIC_NAME)
        named = 0 if not title or other_product else sum(w in asked for w in title) / len(title)
        m["score"] += TITLE_BONUS * named
        # Naming a whole name ("Website Lead Desk") beats naming part of another ("Unified Lead Desk"), when the question
        # is about that thing or its price. Not when it asks something more ("What does it never do?"): then a passage
        # about that leads. Not for FAQ titles: they are questions, and a short one is easy to name.
        more = any(w not in _STOP | _PRICE_WORDS | _ASK_WORDS and w not in title for w in asked)
        if named == 1 and len(title) > 1 and m["kind"] != "faq" and (price or not more):
            m["score"] += TITLE_BONUS
        # Naming a thing, not just a price word: "Plans and prices" is not named by "price".
        names_thing = any(w not in _PRICE_WORDS and w in asked for w in title)
        names_a_title = names_a_title or (names_thing and m["kind"] != "faq")
        # A price question that names a plan, even in part ("the website chat"): that plan's price leads.
        if names_thing and m["source"].startswith("plan:") and price:
            m["score"] += TITLE_BONUS
        # Answers about fees and prices lead only questions about money ("How long does setup take?").
        if not price and any(w in _MONEY_TITLE for w in title):
            m["score"] -= TITLE_BONUS / 2
        # "What do you offer?", "Tell me about Deskavo": the passages about Deskavo as a whole lead.
        if overview and "deskavo" in title:
            m["score"] += TITLE_BONUS
    for m in passages:
        title = words(m["title"])
        # A general price question ("How much does it cost?") names no plan: the overview of all prices leads.
        if price and not names_a_title and "price" in title:
            m["score"] += TITLE_BONUS
        # A question about going over an allowance: the passage about limits leads.
        if limits and m["kind"] == "faq" and "limit" in title:
            m["score"] += TITLE_BONUS


async def ensure_local_knowledge(knowledge, business_id):
    """Local development only: publishes the site's own wording as the agent's knowledge, so the agent works at once
    and follows the pages when their wording, or the AI switch, changes. Answers an admin added are kept. Returns the
    new version, or None when the live one already matches. Real deployments need an admin to approve a draft."""
    live = await knowledge.published(business_id)
    items = deskavo_items()
    if live:
        current = await knowledge.passages(business_id, live["version"])
        items = deskavo_items(custom_answers(current))
        want = sorted((i["source"], n, i["title"], i.get("url") or "", body)
                      for i in items for n, body in enumerate(split_text(i["text"]), 1))
        have = sorted((p["source"], p["part"], p["title"], p["url"] or "", p["body"]) for p in current)
        if live["embeddingModel"] == knowledge.embeddings.name and want == have:
            return None
    made = await knowledge.draft(business_id, items)
    return await knowledge.publish(business_id, made["version"])
