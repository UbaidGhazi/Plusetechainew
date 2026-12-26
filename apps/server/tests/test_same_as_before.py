"""Every dashboard, admin, sign-in, widget and phone line answer is the same as from the first (JavaScript) server.

Both servers get the same steps, each on its own copy of the sample data; scripts/replay-http.js runs the first one now, not
from a recording, because the sample data's dates follow today. Then status, body and the headers that matter are compared:
new ids by their pairing, times within ten minutes, a field's error message when the first server had its own wording.

A step: a request {as, method, url, body, headers}, {event} (a signed phone line event), {sql, params}, {tick: seconds},
{mail} (the last account email), {deliver} (staff alerts sent), {broken} (answer service down). save="x" keeps the answer
for {{x.id}} in later steps; {{totp}} is a sign-in code.
"""

import asyncio
import json
import re
import subprocess
from datetime import datetime

import pytest

from app import background
from app.auth.guard import Rate
from app.auth.passwords import totp
from app.clock import now_ms
from app.faq_chat import answer_faq
from app.notifications import Notifier
from app.signing import sign_event
from demo import ROOT

from .conftest import PULSE
from .http_steps import SCENARIOS

SECRET = "replay-secret-0123456789abcdef"
DEMO = ("demo", "JBSWY3DPEHPK3PXP")
HEADERS = ("content-disposition", "content-security-policy", "cache-control", "x-robots-tag", "referrer-policy", "access-control-allow-origin")
UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
TIME = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z")
DEFAULT_WORDING = re.compile(r"Invalid|Too (small|big)|Expected|Unrecognized|Required")

NEW_WORDING = re.compile(r"Fill this in|Add at least one|Up to \d|Choose a valid time zone")


class Sender:
    name = "smtp"

    def __init__(self):
        self.mails, self.alerts = [], []

    async def send(self, to, kind=None, business_name=None, lead_ref=None, **mail):
        if kind:
            self.alerts.append([to, kind, business_name, lead_ref])
        else:
            self.mails.append({"to": to, **mail})


class Replay:
    def __init__(self, client_for, db):
        self.started, self.offset, self.broken, self.saved, self.people, self.sender = now_ms(), 0, False, {}, {}, Sender()
        self.db = db

        async def answer(message, faqs):
            if self.broken:
                raise RuntimeError("down")
            return await answer_faq(message, faqs)

        many = Rate(10_000, 60)
        settings = dict(now=self.now, business_id=PULSE, account_sender=self.sender, notification_sender=self.sender, demo_sign_in=DEMO,
                        voice_events_secret=SECRET, faq_answer=answer, db=db, rates={k: many for k in ("auth", "inquiry", "chat", "agent")})
        self.client = client_for(**settings)

    def now(self):
        return self.started + self.offset

    def look(self, path):
        v = self.saved
        for k in path.split("."):
            v = v[int(k)] if isinstance(v, list) else v.get(k)
        return v

    def value(self, name):
        if name.startswith("totp"):
            return totp(self.look(name[5:]) if ":" in name else DEMO[1], self.now())
        return self.look(name)

    def fill(self, v):
        if isinstance(v, str):
            if whole := re.fullmatch(r"\{\{([^}]+)\}\}", v):
                return self.value(whole[1])
            return re.sub(r"\{\{([^}]+)\}\}", lambda m: str(self.value(m[1])), v)
        if isinstance(v, list):
            return [self.fill(x) for x in v]
        return {k: self.fill(x) for k, x in v.items()} if isinstance(v, dict) else v

    async def http(self, method, url, body=None, headers=None, raw=None, **who):
        me = self.people.setdefault(who.get("as") or "visitor", {"cookies": {}, "csrf": None})
        headers = {**(headers or {}), "cookie": "; ".join(f"{k}={v}" for k, v in me["cookies"].items())}
        if me["csrf"] and method != "GET":
            headers.setdefault("x-csrf-token", me["csrf"])
        if body is not None or raw is not None:
            headers.setdefault("content-type", "application/json")
        self.client.cookies.clear()
        res = await self.client.request(method, url, headers=headers, content=raw if raw is not None else None if body is None else json.dumps(body))
        for cookie in res.headers.get_list("set-cookie"):
            name, value = re.match(r'([^=]+)="?([^;"]*)', cookie).groups()
            if value and "Max-Age=0" not in cookie:
                me["cookies"][name] = value
            else:
                me["cookies"].pop(name, None)
        try:
            answer = res.json()
        except ValueError:
            answer = res.text
        if url == "/api/auth/csrf" and res.is_success:
            me["csrf"] = answer["token"]
        return {"status": res.status_code, "headers": dict(res.headers), "body": answer}

    async def step(self, raw):
        s, result = self.fill(raw), {}
        if "sql" in s:
            result = {"body": json.loads(self.client.app.router.default_response_class(await self.db.query(s["sql"], s.get("params", []))).body)}
        elif "tick" in s:
            self.offset += s["tick"] * 1000
        elif "broken" in s:
            self.broken = s["broken"]
        elif "mail" in s:
            m = self.sender.mails[-1]
            result = {"body": {"to": m["to"], "subject": m["subject"], "text": re.sub(r"token=\S+", "", m["text"]), "count": len(self.sender.mails),
                               "token": re.search(r"token=([^\"&\s]+)", m["text"])[1]}}
        elif "deliver" in s:
            await self.client.app.state.notifier.deliver_pending()
            result = {"body": sorted(self.sender.alerts)}
            self.sender.alerts.clear()
        elif "event" in s:
            text = json.dumps(s["event"]).encode()
            result = await self.http("POST", "/api/voice/events", raw=text, headers={
                "x-pulse-voice-signature": sign_event(s.get("secret", SECRET), text, self.now()), "x-pulse-voice-attempt": str(s.get("attempt", 1))})
        else:
            result = await self.http(**s)
        await background.settle()
        if "save" in raw:
            self.saved[raw["save"]] = result.get("body")
        return result

NEW = {"setupCents", "monthlyCents", "paysByCard", "cardAvailable", "cardTest", "paidAt", "rate", "byCard", "invite"}  # added since


class Same:
    """Compares the two answers and lists what differs."""

    def __init__(self):
        self.pairs, self.back, self.found = {}, {}, []

    def text(self, a, b):
        ids_a, ids_b = UUID.findall(a), UUID.findall(b)
        if len(ids_a) != len(ids_b):
            return False
        for x, y in zip(ids_a, ids_b, strict=True):
            if self.pairs.setdefault(x, y) != y or self.back.setdefault(y, x) != x:
                return False
        for x, y in zip(TIME.finditer(a), TIME.finditer(b), strict=False):
            if abs((datetime.fromisoformat(x[0]) - datetime.fromisoformat(y[0])).total_seconds()) > 600:
                return False
        return TIME.sub("T", UUID.sub("I", a)) == TIME.sub("T", UUID.sub("I", b))

    def check(self, where, a, b):
        if isinstance(a, dict) and isinstance(b, dict):
            for k in [*a, *(k for k in b if k not in a)]:
                if k in ("token", "secret", "uri", "provider") or (k in NEW and k not in a):
                    continue
                if k not in a or k not in b:
                    self.found.append(f"{where}.{k}: only {'new' if k in b else 'old'}: {(b if k in b else a)[k]!r:.200}")
                elif k == "fieldErrors":
                    self.field_errors(where, a[k], b[k])
                else:
                    self.check(f"{where}.{k}", a[k], b[k])
        elif isinstance(a, list) and isinstance(b, list):
            if len(a) != len(b):
                self.found.append(f"{where}: {len(a)} items, now {len(b)}: {str(a):.300} | {str(b):.300}")
            for i, (x, y) in enumerate(zip(a, b, strict=False)):
                self.check(f"{where}[{i}]", x, y)
        elif isinstance(a, str) and isinstance(b, str):
            if not self.text(a, b):
                self.found.append(f"{where}: {a!r:.200} | {b!r:.200}")
        elif isinstance(a, float) and isinstance(b, float):
            if abs(a - b) > 1e-6:
                self.found.append(f"{where}: {a} | {b}")
        elif a != b or isinstance(a, bool) != isinstance(b, bool):
            self.found.append(f"{where}: {a!r:.200} | {b!r:.200}")

    def field_errors(self, where, a, b):
        if not set(a) <= set(b):  # now also says what else is wrong
            self.found.append(f"{where}.fieldErrors: {a} | {b}")
        for k in set(a) & set(b):
            if not DEFAULT_WORDING.match(a[k][0]) and a[k][0] != b[k][0] and not NEW_WORDING.match(b[k][0]):
                self.found.append(f"{where}.fieldErrors.{k}: {a[k]} | {b[k]}")


@pytest.mark.parametrize("name", SCENARIOS)
async def test_same_answers(name, client_for, db_copy, monkeypatch):
    monkeypatch.setattr(Notifier, "auto", False)
    steps, new = SCENARIOS[name], Replay(client_for, db_copy)
    old = asyncio.create_task(asyncio.to_thread(
        subprocess.run, ["node", "scripts/replay-http.js"], cwd=ROOT, input=json.dumps(steps).encode(), capture_output=True))
    answers = [await new.step(s) for s in steps]
    node = await old
    assert node.returncode == 0, node.stderr.decode()[-2000:]
    before, same = json.loads(node.stdout), Same()
    for i, (step, a, b) in enumerate(zip(steps, before, answers, strict=True)):
        where = f"{i} {step.get('as', '')} {step.get('method', '')} {step.get('url') or str(step)[:90]}"
        if a.get("status") != b.get("status"):
            same.found.append(f"{where}: {a.get('status')} | {b.get('status')}: {str(a.get('body')):.250} | {str(b.get('body')):.250}")
            continue
        same.check(where, a.get("body"), b.get("body"))
        for h in HEADERS:
            same.check(f"{where} {h}", a.get("headers", {}).get(h), b.get("headers", {}).get(h))
    assert not same.found, f"{len(same.found)} differences\n" + "\n".join(same.found[:60])
