"""WhatsApp works exactly as on the first (JavaScript) server: the answers, leads, notes, history, alerts and limits.
Recorded by scripts/record-golden-whatsapp.js."""

import base64
import json
import re
from pathlib import Path

import pytest

from app.agents.models import LocalEmbeddings
from app.agents.site.knowledge import Knowledge, ensure_local_knowledge
from app.agents.whatsapp.agent import SYSTEM_PROMPT
from app.agents.whatsapp.knowledge import FaqKnowledge, keywords
from app.agents.whatsapp.rules import name_from
from app.clock import iso
from app.signing import sign_event

from .conftest import PULSE

GOLDEN = json.loads((Path(__file__).parent / "golden/whatsapp.json").read_text(encoding="utf-8"))
SECRET = "whatsapp-golden-secret-0123456789"
UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")


def comparable(value):
    """IDs become id1, id2... in the order they appear, so two runs can be compared."""
    seen = {}
    text = json.dumps(value, default=iso, ensure_ascii=False, sort_keys=True)
    return json.loads(UUID.sub(lambda m: seen.setdefault(m[0], f"id{len(seen) + 1}"), text))


class Outside:
    """The AI and the voice service, answering from the script."""

    def __init__(self):
        self.answers, self.asked, self.name = [], [], "scripted"

    async def generate(self, system, input, schema, **_):
        assert system == SYSTEM_PROMPT
        self.asked.append(input)
        answer = self.answers.pop(0) if self.answers else "fail"
        if answer == "fail":
            raise RuntimeError("scripted failure")
        return schema.model_validate(answer)

    async def transcribe(self, mime, data):
        said = base64.b64decode(data).decode()
        if said == "BROKEN":
            raise RuntimeError("down")
        if said == "MUMBLE":
            return {"text": "", "language": "other"}
        return {"text": said, "language": "fr" if re.search("bonjour|vous", said, re.I) else "en"}


@pytest.fixture(scope="module")
async def ready(db):
    for sql, params in GOLDEN["setup"]:
        await db.query(sql, params)
    await ensure_local_knowledge(Knowledge(db, LocalEmbeddings()), PULSE)


@pytest.fixture
def server(client_for, ready):
    outside, clock = Outside(), {}
    settings = dict(business_id=PULSE, now=lambda: clock["now"], whatsapp_secret=SECRET, transcriber=outside, rates={})
    clients = {False: client_for(**settings), True: client_for(**settings, whatsapp_chat=outside)}
    for c in clients.values():
        c.app.state.notifier.auto = False
    return outside, clock, clients


# One test, in the recorded order: limits and references count across customers.
async def test_same_answers_and_same_records(db, server):
    outside, clock, clients = server
    for scenario in GOLDEN["scenarios"]:
        outside.answers, outside.asked = list(scenario["ai"] or []), []
        for step in scenario["steps"]:
            if "sql" in step:
                await db.query(step["sql"], step["params"])
                continue
            clock["now"] = step["now"]
            body = json.dumps(step["event"]).encode()
            res = await clients[bool(scenario["ai"])].post(
                "/api/whatsapp/events", content=body, headers={"x-pulse-wa-signature": sign_event(SECRET, body, step["now"])})
            assert (step["event"], res.json()) == (step["event"], step["answer"])
        assert outside.asked == scenario["asked"]
        for table, sql in GOLDEN["dump"].items():
            rows = await db.query(f"{GOLDEN['mine']} {sql}", [scenario["phone"], scenario["email"]])
            assert (scenario["phone"], table, comparable(rows)) == (scenario["phone"], table, comparable(scenario["left"][table]))
    assert GOLDEN["usage"] == await db.query(
        """select b.name, count(*) as n from usage_events e join businesses b on b.id = e.business_id
            where e.kind = 'wa_conversation' group by b.name order by b.name""")
    assert GOLDEN["limits"] == await db.query(
        "select action, details from activity_log where entity_type = 'channel' and action like 'usage.%' order by id")


async def test_same_faq_search(db, ready):
    knowledge = FaqKnowledge(LocalEmbeddings())
    for g in GOLDEN["search"]:
        found = await knowledge.search(db, "00000062-0000-4000-8000-000000000002", g["q"])
        assert (keywords(g["q"]), [{"ref": f["ref"], "confident": f["confident"]} for f in found]) == (g["words"], g["found"])


def test_same_prompt_and_names():
    assert SYSTEM_PROMPT == GOLDEN["prompt"]
    assert [name_from(g["text"]) for g in GOLDEN["names"]] == [g["name"] for g in GOLDEN["names"]]
