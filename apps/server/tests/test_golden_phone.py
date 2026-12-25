"""The phone agent is told, says and saves exactly the same as on the first (JavaScript) server. Recorded by
scripts/record-golden-phone.js."""

import json
from pathlib import Path

from app.agents.phone import phones
from app.agents.phone.actions import Actions
from app.agents.phone.call_leads import PhoneCall
from app.agents.phone.numbers import callback_number
from app.agents.phone.receptionist import (
    LISTEN,
    VOICE_CHOICES,
    greeting_for,
    knowledge_for_call,
    receptionist_prompt,
    receptionist_settings,
)
from app.agents.phone.summary import SYSTEM_PROMPT, AfterCall
from app.lead_emails import LeadMailer

from .test_golden_whatsapp import comparable

GOLDEN = json.loads((Path(__file__).parent / "golden/phone.json").read_text(encoding="utf-8"))
TZ = "America/Toronto"
MONDAY = 1_797_883_200_000


def test_it_is_told_the_same():
    for g in GOLDEN["prompts"]:
        prompt = receptionist_prompt(knowledge_for_call(g["passages"]), g["hours"], TZ, g["now"], g["name"], g["seesNumber"], g["soFar"])
        assert prompt == g["prompt"].replace("\u202f", " ")
    settings = receptionist_settings("p", "g")
    assert settings["agent"].pop("listen") == {"provider": LISTEN}  # the old server's (nova-3) spoke over callers who paused
    assert settings == {**GOLDEN["settings"], "agent": {k: v for k, v in GOLDEN["settings"]["agent"].items() if k != "listen"}}
    assert [[r, n, greeting_for(r, n)] for r, n, _ in GOLDEN["greetings"]] == GOLDEN["greetings"]
    assert VOICE_CHOICES == GOLDEN["voices"]


def test_the_phone_companies_get_the_same():
    token = phones.sign_call_token("secret", {"c": "CA1", "f": None, "v": "é"}, MONDAY)
    assert token == GOLDEN["token"]
    key = "A" * 43 + "="
    twilio, telnyx = phones.Twilio(None, "AC", "t"), phones.Telnyx(None, "k", key)
    dropped = "https://x.test/d?a=1&b=2"
    assert GOLDEN["xml"] == {
        "twilio": twilio.stream("wss://x.test/s", token, dropped),
        "twilioLast": twilio.stream("wss://x.test/s", token, None),
        "telnyx": telnyx.stream("wss://x.test/s", token, dropped),
        "dial": phones.dial("+15550100100", "https://x.test/r?token=a&b", "+15550100199", "https://x.test/b?token=c"),
        "dialNoCaller": phones.dial("+15550100100", "https://x.test/r", None, "https://x.test/b"),
        "briefing": phones.briefing("<pricing> & \"two\" clinics'", "https://x.test/accept?token=1"),
        "briefingNoReason": phones.briefing(None, "https://x.test/accept"),
        "bye": phones.say_and_hang_up("It's <over>"), "connect": phones.CONNECT, "hangUp": phones.HANG_UP,
    }
    params = {"To": "+1", "CallSid": "CA", "Empty": ""}
    assert phones.twilio_signature("12345", "https://example.com/a?b=1", params) == GOLDEN["signature"]
    assert [[n, callback_number(n)] for n, _ in GOLDEN["numbers"]] == GOLDEN["numbers"]


class Scripted:
    def __init__(self, summary):
        self.summary, self.asked = summary, []

    async def generate(self, system, input, schema, **_):
        self.asked.append({"system": system, "input": input})
        if self.summary == "fail":
            raise RuntimeError("scripted")
        return schema(summary=self.summary, nextStep="x")


# One test, in the recorded order: references count across customers.
async def test_calls_answer_and_save_the_same(db):
    mailer = LeadMailer(db, None, "team@example.test")
    mailer.auto = False
    for customer in GOLDEN["customers"]:
        [marker] = await db.query("select coalesce(max(id), 0)::int as marker from activity_log")
        for step in customer["steps"]:
            if "sql" in step:
                await db.query(step["sql"], step["params"])
                continue
            c, now = step["call"], step["now"]
            call = PhoneCall(c["callSid"], c["businessId"], c["from"], c["timeZone"], c["hours"], c["startedAt"], c["test"],
                             c["canTransfer"], voice=c["voice"])
            actions = Actions(db, None, mailer, lambda now=now: now)
            for a in step["actions"]:
                assert (a["name"], a["args"], await actions.run(a["name"], a["args"], call)) == (a["name"], a["args"], a["answer"])
            assert call.memory.get("transfer_reason") == step["reasonForStaff"]
            ending = step["ending"]
            model = Scripted(ending["summary"]) if ending["summary"] else None
            await AfterCall(db, model, None, mailer).run(call, ending["transcript"], ending["reason"], now + 95_400)
            assert (model.asked if model else []) == step["asked"]
        for table, sql in GOLDEN["dump"].items():
            mine = f"{GOLDEN['mine'] if 'mine)' in sql or '$2' in sql else ''} {sql}"
            rows = await db.query(mine, [marker["marker"], customer["like"]] if "$2" in mine else [marker["marker"]])
            assert (customer["like"], table, comparable(rows)) == (customer["like"], table, comparable(customer["left"][table]))
    assert SYSTEM_PROMPT  # compared above, through what the model was asked
