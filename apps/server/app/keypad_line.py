"""The shared phone line: a keypad menu in front of several businesses on one number (spec 9, handoff pages 4 to 6).

  menu (no AI, not billed) -> the caller picks a business -> a session for that business only -> answers from its approved
  FAQs, or takes a name, number and reason: a phone lead, an alert to its staff and a summary to its callback inbox.

An unclear choice is asked once more, then the call ends: no business is guessed and nothing about the caller is kept.
Audio is never recorded. Deskavo's own number does not come here: agents/phone answers it.

Minutes: each business has its own monthly allowance. Starting a session locks its channel and holds up to ten minutes of
what is left, so calls at the same time cannot pass the limit. When the held time runs out the caller goes to voicemail.
The seconds used are counted once, when the session ends, and compared with what the phone company reports.
"""

import math
import re

from . import background
from .activity import log_activity, log_once_per_cycle
from .clock import iso, ms
from .customer_leads import add_note, digits, earlier_lead_note, join_lead, lock_customer, same_customer
from .errors import ApiError
from .faq_chat import live_faqs
from .hours import hours_in_words
from .notifications import enqueue_notifications, staff_of
from .usage import WARN_RATIO, usage_rows
from .when import next_business_day, today_in

MAX_CALL_SECONDS = 10 * 60
MENU_TRIES = NUMBER_TRIES = 2
TOLERANCE_SECONDS = 5  # our seconds and the phone company's may differ this much
STALE_GRACE_SECONDS = 120
DIGITS = {w: str(i) for i, w in enumerate("zero one two three four five six seven eight nine".split())} | {"oh": "0"}
WANTS_CALLBACK = re.compile(r"\b(call ?back|message|someone|person|human|staff|team)\b", re.I)

ANYTHING_ELSE = 'Anything else? Ask another question, or say "callback" to leave a message.'
ASK_NAME = "I can take a message so the team can call you back. What's your name?"
UNAVAILABLE = "Sorry, this number is not taking calls right now. Please try again later. Goodbye."
HANGUP = {"type": "hangup"}


def say(text):
    return {"type": "say", "text": text}


def gather(input="speech"):
    return {"type": "gather", "input": input}


def answer(*actions, left=None):
    """left: seconds the session may still use; the phone company ends it after that."""
    return {"actions": list(actions), "aiSecondsLeft": left}


def _menu(names):
    return "Please " + ", ".join(f"press {i} for {n}" for i, n in enumerate(names, 1)) + "."


def menu_choice(said, names):
    """The option picked (from 0): a key, its number said aloud, or one business's name. None when it is unclear."""
    text = said.strip().lower()
    if re.fullmatch(r"[0-9]", text):
        return int(text) - 1 if 1 <= int(text) <= len(names) else None
    numbers = {int(DIGITS[w]) - 1 for w in re.split(r"[^a-z0-9]+", text) if w != "oh" and w in DIGITS}
    picks = {i for i in numbers if 0 <= i < len(names)} | {i for i, n in enumerate(names) if text and n.lower() in text}
    return picks.pop() if len(picks) == 1 else None


def spoken_number(said):
    """A callback number from keys or speech, or None."""
    digits = re.sub(r"[^0-9]", "", said) or "".join(DIGITS.get(w, "") for w in re.split(r"[^a-z]+", said.lower()))
    return digits if 10 <= len(digits) <= 15 else None


class KeypadLine:
    def __init__(self, db, notifier, faq_answer, now):
        self.db, self.notifier, self.faq_answer, self.now = db, notifier, faq_answer, now

    async def handle(self, event, attempt):
        """One event from the phone company: what the caller hears next, or None for an unknown call. The same event again
        gets the same answer, and nothing is counted twice."""
        after = []
        async with self.db.transaction() as tx:
            fresh = await tx.query("""insert into voice_events (id, call_id, type, attempts) values ($1, $2, $3, $4)
                                      on conflict (id) do nothing returning id""", [event.id, event.callId, event.type, attempt])
            if not fresh:
                [first] = await tx.query("update voice_events set attempts = attempts + 1 where id = $1 returning response, call_id", [event.id])
                if first["call_id"] != event.callId:
                    raise ApiError(409)  # an event of another call
                return {**(first["response"] or answer()), "duplicate": True}
            told = await self._event(tx, event, attempt, after)
            if told is None:
                await tx.query("delete from voice_events where id = $1", [event.id])  # not kept for a call we do not know
                return None
            await tx.query("update voice_events set response = $2 where id = $1", [event.id, told])
        for work in after:
            work()
        return told

    # ---- reading and writing ----

    async def _options(self, q, digits=None, channel=None, lock=False):
        """The voice channels on a number in menu order, or one channel, with what a call needs to know."""
        return await q.query(
            f"""select c.id, c.state, b.id as business_id, b.name, b.tenant_id, b.time_zone, b.hours, b.fallback_destination, b.callback_inbox,
                       t.status as tenant_status
                  from channels c join businesses b on b.id = c.business_id join tenants t on t.id = b.tenant_id
                 where c.kind = 'voice' and {"c.id = $1" if channel else "regexp_replace(coalesce(c.phone_number, ''), '[^0-9]', '', 'g') = $1"}
                 order by b.name {"for update of c" if lock else ""}""", [channel or digits])

    async def _update(self, q, call, **fields):
        call.update(fields)
        await q.query(f"update voice_calls set {', '.join(f'{k} = ${i}' for i, k in enumerate(fields, 2))} where id = $1",
                      [call["id"], *fields.values()])

    async def _log(self, q, option, action, level="info", write=log_activity, **details):
        await write(q, action, option["business_id"], entity_type="channel", entity_id=option["id"], level=level, **details)

    async def _usage(self, q, option):
        [u] = await usage_rows(q, self.now(), [option["business_id"]])
        return {"used": u["voiceMinutesUsed"], "limit": u["voiceMinutesLimit"], "cycleStart": u["cycleStart"], "cycleEnd": u["cycleEnd"]}

    async def _warn(self, q, option, usage):
        """At 80% and at the limit, each once a month."""
        for action, share in (("usage.warning", WARN_RATIO), ("usage.cap_reached", 1)):
            if usage["limit"] and usage["used"] >= usage["limit"] * share:
                await self._log(q, option, action, "warning", log_once_per_cycle, kind="voice_minutes", **usage)

    async def _compare(self, q, call, option):
        ours, theirs = call["ai_seconds"], call["provider_seconds"]
        if None not in (ours, theirs) and abs(ours - theirs) > TOLERANCE_SECONDS:
            await self._log(q, option, "voice.usage_mismatch", "warning", callId=call["id"], pulseSeconds=ours, providerSeconds=theirs)

    async def _end_session(self, q, call):
        """Ends a running session and counts its seconds, never more than the call held."""
        if not call["ai_started_at"] or call["ai_ended_at"]:
            return
        [option] = await self._options(q, channel=call["channel_id"])
        seconds = max(0, min(self._elapsed(call), call["reserved_seconds"]))
        await self._update(q, call, ai_ended_at=iso(self.now()), ai_seconds=seconds)
        if seconds:
            await q.query(
                """insert into usage_events (business_id, channel_kind, kind, quantity, occurred_at, provider_event_id, session_id)
                   values ($1, 'voice', 'voice_minutes', $2, $3, $4, $5) on conflict (provider_event_id) do nothing""",
                # Minutes to two decimals, rounded up so a short session is never free.
                [call["business_id"], math.ceil(seconds / 60 * 100) / 100, call["ai_started_at"], f"voice:{call['id']}", call["id"]])
        await self._warn(q, option, await self._usage(q, option))
        await self._compare(q, call, option)

    def _elapsed(self, call):
        return round((self.now() - ms(call["ai_started_at"])) / 1000)

    async def _finish(self, q, call, outcome, **more):
        """No details of the caller stay on the call."""
        await self._update(q, call, state="ended", outcome=outcome, capture={}, **more)

    async def _voicemail(self, q, call, option, words="Connecting you to voicemail for {}. Please leave a message after the tone."):
        """The business's approved fallback, or a neutral goodbye."""
        to = option["fallback_destination"]
        await self._finish(q, call, "voicemail" if to else "no_fallback")
        if to:
            return answer(say(words.format(option["name"])), {"type": "voicemail", "destination": to})
        return answer(say(f"Sorry, {option['name']} can't take calls right now. Please try again later. Goodbye."), HANGUP)

    async def _outage(self, q, call, option, reason):
        await self._end_session(q, call)
        await self._log(q, option, "voice.fallback", "error", reason=reason, to="voicemail", incident=True, callId=call["id"])
        return await self._voicemail(q, call, option)

    # ---- the call ----

    async def _event(self, q, event, attempt, after):
        calls = await q.query("select * from voice_calls where id = $1 for update", [event.callId])
        if event.type == "call.started":
            return answer(HANGUP) if calls else await self._start(q, event)
        if not calls:
            return None
        [call] = calls
        if attempt > 1 and call["business_id"]:  # our earlier answer did not arrive
            await log_activity(q, "voice.event_retried", call["business_id"], entity_type="channel", entity_id=call["channel_id"],
                               eventId=event.id, type=event.type, attempt=attempt)
        match event.type:
            case "call.input":
                return await self._input(q, call, (event.input or "").strip(), after)
            case "session.failed":
                if call["state"] == "ended":
                    return answer(HANGUP)
                if not call["channel_id"]:  # still in the menu: nothing to hand over
                    await self._finish(q, call, "unavailable", ended_at=iso(self.now()))
                    return answer(say(UNAVAILABLE), HANGUP)
                [option] = await self._options(q, channel=call["channel_id"])
                return await self._outage(q, call, option, event.reason or "provider_failure")
            case "call.ended":
                await self._end_session(q, call)
                await self._finish(q, call, call["outcome"] or "hung_up", ended_at=call["ended_at"] or iso(self.now()))
            case "usage.reported":
                await self._update(q, call, provider_seconds=event.seconds or 0)
                if call["channel_id"]:
                    [option] = await self._options(q, channel=call["channel_id"])
                    await self._compare(q, call, option)
        return answer()

    async def _start(self, q, event):
        digits, now = re.sub(r"[^0-9]", "", event.to or ""), iso(self.now())
        options = await self._options(q, digits) if digits else []
        tenants = {o["tenant_id"] for o in options}
        taking = any(o["tenant_status"] != "cancelled" for o in options)
        await q.query(
            "insert into voice_calls (id, phone_number, tenant_id, state, outcome, started_at, ended_at) values ($1, $2, $3, $4, $5, $6, $7)",
            [event.callId, digits, tenants.pop() if len(tenants) == 1 else None, "menu" if taking else "ended",
             None if taking else "unavailable", now, None if taking else now])
        if not taking:
            return answer(say(UNAVAILABLE), HANGUP)
        return answer(say(f"Thanks for calling. This line is answered by an AI receptionist. {_menu([o['name'] for o in options])}"),
                      gather("digits_or_speech"))

    async def _pick(self, q, call, picked):
        """The caller chose a business: its session starts if it is live and has minutes left."""
        [option] = await self._options(q, channel=picked["id"], lock=True)
        business = option["business_id"]
        await self._update(q, call, business_id=business, channel_id=option["id"], tenant_id=option["tenant_id"])
        if option["state"] != "on" or option["tenant_status"] != "active":
            return await self._voicemail(q, call, option)

        # A call whose end was never reported would hold its minutes for ever: once its time is over, count and release it.
        for stale in await q.query(
                """select * from voice_calls where business_id = $1 and id <> $2 and ai_started_at is not null and ai_ended_at is null
                      and ai_started_at + make_interval(secs => reserved_seconds + $3) < $4 for update""",
                [business, call["id"], STALE_GRACE_SECONDS, iso(self.now())]):
            await self._end_session(q, stale)
            await self._finish(q, stale, stale["outcome"] or "hung_up")

        usage, hold = await self._usage(q, option), MAX_CALL_SECONDS
        if usage["limit"] is not None:
            [r] = await q.query(
                """select coalesce(sum(reserved_seconds), 0)::int as held from voice_calls
                    where business_id = $1 and ai_started_at is not null and ai_ended_at is null and id <> $2""", [business, call["id"]])
            left = math.floor(usage["limit"] * 60 - usage["used"] * 60 - r["held"])
            if left < 60:
                await self._warn(q, option, {**usage, "used": max(usage["used"], usage["limit"])})
                return await self._voicemail(q, call, option)
            hold = min(hold, left)
        await self._update(q, call, state="ai", ai_started_at=iso(self.now()), reserved_seconds=hold)
        hours = hours_in_words(option["hours"])
        return answer(say(f"You're through to the AI receptionist for {option['name']}.{f' Our hours are {hours}.' if hours else ''}"
                          ' You can ask a question, or say "callback" to leave a message for the team.'), gather(), left=hold)

    async def _input(self, q, call, said, after):
        if call["state"] == "ended":
            return answer(HANGUP)
        if call["state"] == "menu":
            options = await self._options(q, call["phone_number"])
            names = [o["name"] for o in options]
            if (choice := menu_choice(said, names)) is not None:
                return await self._pick(q, call, options[choice])
            tries = call["menu_attempts"] + 1
            if tries >= MENU_TRIES:
                await self._finish(q, call, "unclear", menu_attempts=tries)
                return answer(say("Sorry, we couldn't tell which business you need. Please call again. Goodbye."), HANGUP)
            await self._update(q, call, menu_attempts=tries)
            return answer(say(f"Sorry, I didn't catch that. {_menu(names)}"), gather("digits_or_speech"))

        [option] = await self._options(q, channel=call["channel_id"])
        left = max(0, call["reserved_seconds"] - self._elapsed(call))
        if not left:
            await self._end_session(q, call)
            await self._log(q, option, "voice.fallback", "warning", reason="time_reserved_used", to="voicemail", callId=call["id"])
            return await self._voicemail(q, call, option, "Sorry, I need to stop here. Connecting you to voicemail for {}.")
        capture = call["capture"] or {}
        match call["state"]:
            case "ai":
                wants = bool(WANTS_CALLBACK.search(said))
                if not wants:
                    faqs = await live_faqs(q, option["business_id"])
                    try:
                        found = await self.faq_answer(said, faqs) if said else None
                    except Exception as err:
                        background.log.warning("keypad line: no answer (%s)", background.error_code(err))
                        return await self._outage(q, call, option, "ai_service_failure")
                    if found:
                        return answer(say(found), say(ANYTHING_ELSE), gather(), left=left)
                await self._update(q, call, state="capture_name")
                return answer(say(ASK_NAME if wants else f"I can't answer that, but {ASK_NAME}"), gather(), left=left)
            case "capture_name":
                if not said:
                    return answer(say(ASK_NAME), gather(), left=left)
                await self._update(q, call, state="capture_number", capture={**capture, "name": said[:100]})
                return answer(say("Thanks. What's the best number to call you back on, including the area code?"),
                              gather("digits_or_speech"), left=left)
            case "capture_number":
                if number := spoken_number(said):
                    await self._update(q, call, state="capture_reason", capture={**capture, "phone": number})
                    return answer(say("Briefly, what's the call about?"), gather(), left=left)
                tries = call["number_attempts"] + 1
                if tries < NUMBER_TRIES:
                    await self._update(q, call, number_attempts=tries)
                    return answer(say("Sorry, please say or key in the full number, including the area code."), gather("digits_or_speech"),
                                  left=left)
                await self._end_session(q, call)
                await self._finish(q, call, "no_number", number_attempts=tries)
                return answer(say("Sorry, I couldn't get a callback number. Please call again. Goodbye."), HANGUP)
        # capture_reason: the callback request, for this business only
        lead = await self._save_lead(q, call, option, capture, said[:1000] or "Callback requested by phone.")
        await self._end_session(q, call)
        await self._finish(q, call, "callback", lead_id=lead["id"], ended_at=iso(self.now()))
        after.append(self.notifier.kick)
        if option["callback_inbox"]:
            after.append(lambda: background.start(self._summary(option, lead), "callback summary"))
        return answer(say(f"Thanks. The {option['name']} team will call you back. Goodbye."), HANGUP)

    async def _save_lead(self, q, call, option, capture, reason):
        business, due = option["business_id"], next_business_day(today_in(option["time_zone"], self.now()))
        await lock_customer(q, business, digits(capture["phone"]))
        known = await same_customer(q, business, [capture["phone"]], name=capture["name"])
        if known and known["open"]:
            await join_lead(q, known, capture, reason, "Call back", due, False, "called again")
            await log_activity(q, "lead.called_again", business, entity_type="lead", entity_id=known["id"], channel="phone", callId=call["id"])
            await enqueue_notifications(q, await staff_of(q, business), "lead.new", known["id"], business)
            return known
        [lead] = await q.query(
            """insert into leads (business_id, channel, contact_name, contact_phone, request, status, next_action, due_date)
               values ($1, 'phone', $2, $3, $4, 'new', 'Call back', $5) returning id, ref""",
            [business, capture["name"], capture["phone"], reason, due])
        if known:
            await add_note(q, lead["id"], earlier_lead_note(known))
        await log_activity(q, "lead.created", business, entity_type="lead", entity_id=lead["id"], channel="phone", callId=call["id"])
        await enqueue_notifications(q, await staff_of(q, business), "lead.new", lead["id"], business)
        return lead

    async def _summary(self, option, lead):
        """Only to the chosen business's callback inbox."""
        try:
            await self.notifier.sender.send(to=option["callback_inbox"], name=option["name"], kind="voice.callback", lead_ref=lead["ref"],
                                            business_name=option["name"])
        except Exception:
            await log_activity(self.db, "notification.failed", option["business_id"], entity_type="lead", entity_id=lead["id"], level="error",
                               kind="voice.callback", channel="callback_inbox", attempt=1, willRetry=False)
