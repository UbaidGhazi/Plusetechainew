"""The chat agent answers exactly as the first (JavaScript) one did: replies, saved state, what the AI is given, and
the requests for the team. Recorded by scripts/record-golden.js."""

import json
from pathlib import Path

import pytest

from app.agents.models import LocalEmbeddings, words
from app.agents.site import graph
from app.agents.site.agent import READ_FILE, SiteAgent
from app.agents.site.knowledge import Knowledge, deskavo_items
from app.hours import asks_hours, closed_then, hours_answer, open_state
from app.training import INDUSTRIES, industries_for_call, is_question, tells_about_business, training_passage
from app.when import check_spoken_when, check_when

from .conftest import PULSE, new_id

GOLDEN = json.loads((Path(__file__).parent / "golden/site_agent.json").read_text(encoding="utf-8"))
# The first agent missed this question (JavaScript sees no word start before "Ê") and handed it to a person.
BETTER_NOW = "Êtes-vous ouverts ?"
FRIDAY = 1_797_620_400_000  # 18 December 2026, 2 pm in Toronto
ZONE = "America/Toronto"


@pytest.fixture(scope="module")
async def knowledge(db):
    await db.query("update businesses set hours = $2, time_zone = $3 where id = $1", [PULSE, "{}", ZONE])
    k = Knowledge(db, LocalEmbeddings())
    await k.publish(PULSE, (await k.draft(PULSE, deskavo_items()))["version"])
    return k


class Scripted:
    """Gives the recorded AI answers and keeps what it was asked."""

    def __init__(self, answers):
        self.answers, self.asked = list(answers), []

    async def generate(self, system, input, schema, max_output_tokens=1024, file=None):
        self.asked.append({"system": system, "input": input, "file": file})
        answer = self.answers.pop(0) if self.answers else "fail"
        if answer == "fail":
            raise RuntimeError("scripted failure")
        return schema.model_validate(answer)


CHATS = [c for c in GOLDEN["chats"] if c["turns"][0]["text"] != BETTER_NOW]


@pytest.mark.parametrize("chat", CHATS, ids=lambda c: c["turns"][0]["text"][:40])
async def test_same_conversation(db, knowledge, chat):
    ai = Scripted(chat["ai"]) if chat["ai"] else None
    agent = SiteAgent(db, knowledge, PULSE, ai, now=lambda: chat["now"])
    chat_id = await agent.start_chat()
    for turn in chat["turns"]:
        r = await agent.reply(chat_id, new_id(), turn["text"], turn.get("file"), keep_requests=chat["whatsapp"])
        assert r["reply"] == turn["reply"]
        [saved] = await db.query("select state, locale from agent_chats where id = $1", [chat_id])
        assert saved == {"state": turn["state"], "locale": turn["locale"]}
        assert r.get("requests") == turn.get("requests")
    assert await db.query("select kind, payload from agent_outbox where chat_id = $1 order by kind", [chat_id]) == chat["outbox"]
    if ai:
        assert ai.asked == [{**a, "system": GOLDEN["prompts"][a["system"]]} for a in chat["asked"]]


def test_the_prompts_are_all_covered():
    assert {graph.SYSTEM, graph.REVIEW, READ_FILE} == set(GOLDEN["prompts"])


def test_same_dates():
    for g in GOLDEN["when"]:
        assert (g["text"], check_when(g["text"], FRIDAY)) == (g["text"], g["when"])
        assert (g["text"], check_spoken_when(g["text"], FRIDAY)) == (g["text"], g["spoken"])


def test_same_hours():
    for g in GOLDEN["hours"]:
        h, now = g["hours"], g["now"]
        assert (open_state(h, ZONE, now), hours_answer(h, ZONE, now), closed_then("sat", 600, h)) == (g["open"], g["answer"], g["closed"])


def test_same_reading_of_messages():
    for g in GOLDEN["texts"]:
        t = g["text"]
        assert {"text": t, "words": words(t), "hours": asks_hours(t), "told": tells_about_business(t), "question": is_question(t)} == {
            **g, "hours": g["hours"] or t == BETTER_NOW}


def test_same_training():
    keys = [i["key"] for i in INDUSTRIES] + ["any"]
    assert {"call": industries_for_call(), "passages": [training_passage(k, a) for k in keys for a in (False, True)]} == GOLDEN["training"]


async def test_same_search_results(knowledge):
    for g in GOLDEN["search"]:
        found = [(h["source"], h["wordMatch"]) for h in await knowledge.search(PULSE, g["query"])]
        assert (g["query"], found) == (g["query"], [(s, w) for s, _, w in g["found"]])
