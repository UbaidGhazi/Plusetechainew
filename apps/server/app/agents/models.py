"""The chat agents' AI parts, behind one switch (models_from_env).

chat model   await generate(system, input, schema) -> an object of that pydantic class. The visitor's text only
             ever goes in input, as data; instructions stay in system. Raising means the service failed: the
             agent then answers without AI.
embeddings   embed_query(text) and embed_documents(texts) -> vectors of EMBEDDING_DIMENSIONS numbers, for the
             knowledge search.

Gemini is used only when SITE_AGENT_AI=gemini is set together with GEMINI_API_KEY. Otherwise the agent runs on the
local embeddings below and no chat model: no key, no cost, nothing leaves the server.
"""

import asyncio
import json
import math
import re
import unicodedata
from urllib.parse import quote

import httpx

EMBEDDING_DIMENSIONS = 768
GEMINI = "https://generativelanguage.googleapis.com/v1beta/models/"

# Words ending in "s" that are not plurals.
_NOT_PLURAL = set("""does this yes plus always was has its his is us thus status bonus focus basis analysis canvas perhaps
whereas across unless""".split())


class AiError(Exception):
    """The AI service failed or answered something unusable."""

    def __init__(self, message, status=None):
        super().__init__(message)
        self.status = status


def ai_error_code(err):
    return getattr(err, "status", None) or type(err).__name__


def words(text):
    """Lower case, accents removed, a plural "s" dropped."""
    plain = re.sub("[\u0300-\u036f]", "", unicodedata.normalize("NFKD", str(text))).lower()
    return [w[:-1] if len(w) > 3 and w.endswith("s") and not w.endswith("ss") and w not in _NOT_PLURAL else w
            for w in re.findall(r"[a-z0-9]+", plain)]


def _hash(text):
    """FNV-1a: a small, stable string hash. The same as the first server's, so saved vectors stay valid."""
    h = 0x811C9DC5
    for c in text:
        h = ((h ^ ord(c)) * 0x01000193) & 0xFFFFFFFF
    return h


class LocalEmbeddings:
    """Each word (and each pair of neighbouring words) lights up one of 768 slots, then the vector is scaled to
    length 1. Texts that share words come out close together."""

    name = "local"

    async def embed_query(self, text):
        v = [0.0] * EMBEDDING_DIMENSIONS
        found = words(text)
        for w in found:
            v[_hash(w) % EMBEDDING_DIMENSIONS] += 1
        for a, b in zip(found, found[1:], strict=False):
            v[_hash(f"{a} {b}") % EMBEDDING_DIMENSIONS] += 0.5
        length = math.hypot(*v) or 1
        return [x / length for x in v]

    async def embed_documents(self, texts):
        return [await self.embed_query(t) for t in texts]


async def gemini_call(http, api_key, model, method, body):
    """One request. The key goes in a header, never in the URL."""
    res = await http.post(f"{GEMINI}{quote(model, safe='')}:{method}", json=body, headers={"x-goog-api-key": api_key}, timeout=None)
    if res.status_code != 200:
        raise AiError(f"gemini {res.status_code}", res.status_code)
    return res.json()


def gemini_json(answer, schema):
    """The model's JSON answer, checked against the schema."""
    candidate = (answer.get("candidates") or [{}])[0]
    if candidate.get("finishReason") != "STOP":
        raise AiError(f"gemini finish {candidate.get('finishReason')}")
    parts = candidate.get("content", {}).get("parts") or []
    return schema.model_validate_json("".join(p.get("text", "") for p in parts))


class GeminiEmbeddings:
    name = "gemini"

    def __init__(self, api_key, http, model=None, timeout=10):
        self.api_key, self.http, self.model, self.timeout = api_key, http, model or "gemini-embedding-001", timeout

    async def _embed(self, texts, task):
        async with asyncio.timeout(self.timeout):
            body = await gemini_call(self.http, self.api_key, self.model, "batchEmbedContents", {"requests": [{
                "model": f"models/{self.model}",
                "content": {"parts": [{"text": t}]},
                "taskType": task,
                "outputDimensionality": EMBEDDING_DIMENSIONS,
            } for t in texts]})
        vectors = [e.get("values") or [] for e in body.get("embeddings") or []]
        if len(vectors) != len(texts) or any(len(v) != EMBEDDING_DIMENSIONS for v in vectors):
            raise AiError("gemini embeddings: unexpected answer")
        return vectors

    async def embed_query(self, text):
        return (await self._embed([text], "RETRIEVAL_QUERY"))[0]

    async def embed_documents(self, texts):
        out = []
        for i in range(0, len(texts), 100):
            out += await self._embed(texts[i:i + 100], "RETRIEVAL_DOCUMENT")
        return out


class GeminiChat:
    """Structured output: the reply must match the schema or it fails. "Busy" answers (429, 500, 503) and dropped
    connections are tried once more after a short pause, within the same time limit."""

    name = "gemini"

    def __init__(self, api_key, http, model=None, timeout=6, retry_delay=0.4):
        self.api_key, self.http, self.model = api_key, http, model or "gemini-3.5-flash-lite"
        self.timeout, self.retry_delay = timeout, retry_delay

    async def generate(self, system, input, schema, max_output_tokens=1024, file=None):
        """file: {"mime", "data" (base64)}, read together with the input."""
        parts = [{"text": json.dumps(input, ensure_ascii=False)}]
        if file:
            parts.append({"inlineData": {"mimeType": file["mime"], "data": file["data"]}})
        config = {
            "temperature": 0.2,
            "maxOutputTokens": max_output_tokens,
            "responseMimeType": "application/json",
            "responseJsonSchema": schema.model_json_schema(),
        }
        if self.model.startswith("gemini-3"):
            # Short answers from given text need no long thinking: about 1 second instead of 2.5 (measured 25 Dec 2026).
            config["thinkingConfig"] = {"thinkingLevel": "minimal"}
        body = {"systemInstruction": {"parts": [{"text": system}]}, "contents": [{"role": "user", "parts": parts}],
                "generationConfig": config}
        async with asyncio.timeout(20 if file else self.timeout):
            try:
                answer = await gemini_call(self.http, self.api_key, self.model, "generateContent", body)
            except (AiError, httpx.TransportError) as err:
                if isinstance(err, AiError) and err.status not in (429, 500, 503):
                    raise
                await asyncio.sleep(self.retry_delay)
                answer = await gemini_call(self.http, self.api_key, self.model, "generateContent", body)
        return gemini_json(answer, schema)


def models_from_env(env, http, switch="SITE_AGENT_AI", timeout=6):
    """(chat, embeddings): Gemini only when switched on, else no chat model and local embeddings.
    timeout: WhatsApp waits longer than the website chat (customers expect a pause there)."""
    choice = env.get(switch) or "local"
    if choice == "gemini":
        if not env.get("GEMINI_API_KEY"):
            raise ValueError(f"{switch}=gemini needs GEMINI_API_KEY.")
        key = env["GEMINI_API_KEY"]
        return (GeminiChat(key, http, env.get("GEMINI_MODEL"), timeout),
                GeminiEmbeddings(key, http, env.get("GEMINI_EMBEDDING_MODEL")))
    if choice != "local":
        raise ValueError(f'Unknown {switch} "{choice}" (use local or gemini).')
    return None, LocalEmbeddings()
