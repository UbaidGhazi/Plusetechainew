"""What the WhatsApp agent knows: a business's live approved FAQs (the highest faq_sets version), searched by meaning.
At most 25 FAQs per business, so their vectors are kept in memory per FAQ set and made again for a new one.

With Gemini embeddings a French question finds the English FAQ that answers it. The local embeddings (no AI) match
shared words only, so they work within one language.
"""

import math
import re

# How sure a match must be to answer from it.
MATCH_THRESHOLD = {"local": 0.5, "gemini": 0.62, "openai": 0.45}

# Local embeddings match shared words, so the small words every question has ("are you", "est-ce que") would make
# unrelated questions look alike. They are dropped before a local search.
_STOP = set("""a an and are as at be but by can could do does for from have how i if in is it me my of on or our please
so that the their there they this to us we what when where which who why will with would you your hi hello thanks
au aux avec ce ces dans de des du elle en est et il je la le les leur ma mais me mes mon ne nous on ou par pas pour qu
que qui sa se ses son sur ta te tes ton tu un une vos votre vous bonjour merci est-ce""".split())


def keywords(text):
    return " ".join(w for w in re.split(r"(?:[^\w'-]|_)+", str(text).lower()) if w and w not in _STOP)


def _unit(v):
    length = math.hypot(*v) or 1
    return [x / length for x in v]


class FaqKnowledge:
    def __init__(self, embeddings):
        self.embeddings, self.local = embeddings, embeddings.name == "local"
        self.threshold = MATCH_THRESHOLD.get(embeddings.name, 0.6)
        self._cache = {}  # business id -> (FAQ set id, its FAQs with vectors)

    async def _live(self, q, business_id):
        rows = await q.query(
            """select f.id, 'F' || f.position as ref, f.question, f.answer, s.id as set_id
                 from faq_sets s join faqs f on f.faq_set_id = s.id
                where s.business_id = $1 and s.version = (select max(version) from faq_sets where business_id = $1)
                order by f.position""", [business_id])
        if not rows:
            return []
        set_id = rows[0]["set_id"]
        if self._cache.get(business_id, (None,))[0] != set_id:
            # Local search compares with the question only: answers share words ("call you back") with other questions.
            vectors = await self.embeddings.embed_documents(
                [keywords(r["question"]) if self.local else f"{r['question']}\n{r['answer']}" for r in rows])
            faqs = [({k: r[k] for k in ("id", "ref", "question", "answer")}, _unit(v)) for r, v in zip(rows, vectors, strict=True)]
            self._cache[business_id] = (set_id, faqs)
        return self._cache[business_id][1]

    async def search(self, q, business_id, text, limit=4):
        """The best matches for a question, best first, each with a score and whether it is a confident match."""
        faqs = await self._live(q, business_id)
        if not faqs or not text.strip():
            return []
        asked = _unit(await self.embeddings.embed_query(keywords(text) if self.local else text))
        found = [{**f, "score": sum(a * b for a, b in zip(asked, v, strict=True))} for f, v in faqs]
        found.sort(key=lambda f: -f["score"])
        return [{**f, "confident": f["score"] >= self.threshold} for f in found[:limit]]
