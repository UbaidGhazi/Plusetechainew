"""Every decision about a WhatsApp message (plan Section 12). The gateway (apps/whatsapp) posts signed events and sends
the replies it gets back:

  duplicate? -> which business owns the number -> plan and monthly limit
  -> the customer's open conversation (a new one after 24 h of quiet counts once)
  -> staff took over? stay quiet -> the agent's turn -> save the replies -> collect and update the lead

Leads: the first message that needs the team makes a lead with the customer's WhatsApp number, their name and the
request; staff get the usual alert. Later messages update that lead, never make a second one.

Limits: conversations per billing cycle (the channel's cap, else the account's or plan's `waConversations`; none set =
unlimited). One 80% warning per cycle. At the cap the agent stops answering: the customer gets one "the team will
reply" message and the lead is still saved. At most WA_MAX_AI_REPLIES AI replies per conversation, then staff take over.
"""

import hashlib
import json
from dataclasses import dataclass
from datetime import UTC, datetime
from urllib.parse import urljoin

from ...activity import log_activity, log_once_per_cycle
from ...background import error_code, log
from ...clock import iso, now_ms
from ...customer_leads import UNKNOWN, add_note, digits, earlier_lead_note, join_lead, lock_customer, same_customer
from ...notifications import enqueue_notifications, staff_of
from ...shared import DATA
from ...usage import WARN_RATIO, cycle_for
from ...when import next_business_day, today_in
from .. import pack
from .rules import Incoming

GAP_MS = DATA["WA_CONVERSATION_GAP_HOURS"] * 3_600_000
MAX_AI_REPLIES = DATA["WA_MAX_AI_REPLIES"]
TAKEOVER_MINUTES = DATA["WA_TAKEOVER_MINUTES"]
VOICE_MAX_SECONDS = DATA["WA_VOICE_MAX_SECONDS"]
QR_TTL_MS = 60_000  # WhatsApp stops accepting a QR code after about a minute
# Turns that need a person. Staff hear about each at most once an hour per conversation.
NEEDS_PERSON = {"handoff", "booking", "person", "limit"}
ALERT_GAP_MS = 60 * 60_000
REPLY_NEXT = "Reply on WhatsApp"


class UnknownNumber(Exception):
    """No business owns this WhatsApp number."""


class LinkCodes:
    """The latest QR code for linking each WhatsApp number. The gateway sends a new one about every 20 seconds until the
    number is linked. In memory only, never in the database or logs."""

    def __init__(self, now=now_ms):
        self.now, self._codes = now, {}

    def set(self, channel_id, qr):
        self._codes[channel_id] = {"qr": qr, "at": self.now()}

    def get(self, channel_id):
        code = self._codes.get(channel_id)
        if code and self.now() - code["at"] > QR_TTL_MS:
            code = self._codes.pop(channel_id) and None
        return code

    def clear(self, channel_id):
        self._codes.pop(channel_id, None)


def clip(text, most):
    return f"{text[:most - 1]}…" if len(text) > most else text


@dataclass
class Chat:
    """One event being handled, inside its database transaction."""

    q: object
    channel: dict
    customer: str  # their number, digits only
    name: str | None = None  # their name on WhatsApp
    conversation: dict | None = None
    note: str | None = None  # for a person to check, on the lead this event makes
    alerts: bool = False  # staff alerts were queued: send them once the transaction is done

    @property
    def business(self):
        return self.channel["business_id"]


async def _channel_for(q, number, lock=""):
    """The WhatsApp channel on a number, with its business, account and plan."""
    rows = await q.query(
        f"""select c.id, c.state, c.monthly_limit, b.id as business_id, b.name, b.tenant_id, b.time_zone,
                   coalesce(s.billing_day, t.billing_day) as billing_day, t.status as tenant_status,
                   coalesce(p.allowances, '{{}}') || t.allowances as allowances
              from channels c join businesses b on b.id = c.business_id join tenants t on t.id = b.tenant_id
              left join subscriptions s on s.business_id = b.id
              left join plans p on p.code = s.plan_code and p.version = s.plan_version
             where c.kind = 'whatsapp' and c.phone_number = $1 {lock}""", [number])
    return rows[0] if rows else None


class WhatsApp:
    """site: Deskavo's own number is answered by the website agent (site.py's SiteDesk)."""

    def __init__(self, db, agent, notifier, transcriber=None, site=None, now=now_ms):
        self.db, self.agent, self.notifier, self.transcriber, self.site, self.now = db, agent, notifier, transcriber, site, now
        self.link_codes = LinkCodes(now)

    def _at(self, plus_ms=0):
        return iso(self.now() + plus_ms)

    async def handle(self, event, attempt=1):
        """One event -> {"actions": [{"type": "send", "text"}], "duplicate"?}. Raises UnknownNumber."""
        parts = answered = None
        if event.type == "message":
            parts = await self._hear(event)
            answered = await self._ask_site(event, parts)
        async with self.db.transaction() as tx:
            fresh = await tx.query(
                "insert into wa_events (id, type, attempts) values ($1, $2, $3) on conflict (id) do nothing returning id",
                [event.id, event.type, attempt])
            if not fresh:  # already handled: the same answer, nothing counted or saved twice
                [seen] = await tx.query("update wa_events set attempts = attempts + 1 where id = $1 returning response", [event.id])
                return {**(seen["response"] or {"actions": []}), "duplicate": True}
            channel = await _channel_for(tx, event.channelNumber, "for update of c")
            if not channel:
                raise UnknownNumber  # rolls back, so the event id is not kept for a number we do not know
            chat = Chat(tx, channel, getattr(event, "from_", None) or getattr(event, "to", None), getattr(event, "name", None))
            body = {"actions": []}
            if event.type == "connection":
                await self._connection(chat, event.status)
            elif event.type == "qr":
                self.link_codes.set(channel["id"], event.qr)
            elif channel["tenant_status"] != "active" or channel["state"] == "off":
                pass
            elif event.type == "staff_message":
                await self._staff_message(chat)
            else:
                body["actions"] = [{"type": "send", "text": text} for text in await self._message(chat, parts, answered)]
            await tx.query("update wa_events set response = $2 where id = $1", [event.id, body])
        if chat.alerts:
            self.notifier.kick()
        return body

    # ---------- before the transaction: voice notes and the website agent ----------

    async def _hear(self, event):
        """The message's parts, with voice notes as words. This runs before the database work, which must not wait
        for it. A part gets `text` and `language`, or `voice` (rules.py). The audio is never stored."""
        parts = [{"kind": p.kind, **({"text": pack.redact(p.text)} if p.text is not None and p.kind != "voice" else {})}
                 for p in event.parts]
        voices = [(p, part) for p, part in zip(event.parts, parts, strict=True) if p.kind == "voice"]
        if not voices or await self.db.query("select 1 from wa_events where id = $1", [event.id]):
            return parts  # nothing to hear, or a repeat: the stored answer is sent again
        for given, part in voices:
            if (given.seconds or 0) > VOICE_MAX_SECONDS:
                part["voice"] = "too_long"
            elif not self.transcriber or not given.audio:
                part["voice"] = "unheard"
            else:
                try:
                    heard = await self.transcriber.transcribe(given.mime or "audio/ogg", given.audio)
                except Exception as err:
                    log.warning("whatsapp voice note not transcribed (%s)", error_code(err))
                    part["voice"] = "unheard"
                    continue
                if not heard["text"]:
                    part["voice"] = "unclear"
                    continue
                part["text"] = pack.redact(heard["text"][:4000])
                if heard["language"] != "other":
                    part["language"] = heard["language"]
        return parts

    async def _ask_site(self, event, parts):
        """On Deskavo's own number: the website agent's turn, or None for the business's own agent."""
        said = Incoming(parts).text
        if not self.site or not said:
            return None
        try:
            channel = await _channel_for(self.db, event.channelNumber)
            if not channel or channel["business_id"] != self.site.business_id or channel["state"] != "on":
                return None
            rows = await self.db.query(
                """select state, language, paused_until from wa_conversations where channel_id = $1 and customer_phone = $2
                    order by last_message_at desc limit 1""", [channel["id"], event.from_])
            last = rows[0] if rows else {"state": {}, "paused_until": None}
            return None if self._paused(last) else await self.site.turn(event.id, event.from_, said, last["state"] or {})
        except Exception as err:
            log.warning("whatsapp: website agent failed (%s); the WhatsApp agent answers", error_code(err))
            return None

    # ---------- events ----------

    async def _connection(self, chat, status):
        channel = chat.channel
        if status == "connected":
            self.link_codes.clear(channel["id"])
        await chat.q.query("update channels set link_status = $2, link_seen_at = $3, updated_at = now() where id = $1",
                           [channel["id"], status, self._at()])
        if status == "needs_relink":
            await log_activity(chat.q, "whatsapp.needs_relink", chat.business, entity_type="channel", entity_id=channel["id"],
                               level="warning")

    async def _staff_message(self, chat):
        """Staff wrote to a customer from the business phone: the agent stays quiet in that chat for a while."""
        rows = await chat.q.query(
            """select id, lead_id, paused_until from wa_conversations where channel_id = $1 and customer_phone = $2
                order by last_message_at desc limit 1 for update""", [chat.channel["id"], chat.customer])
        if not rows:
            return
        [c] = rows
        await chat.q.query("update wa_conversations set paused_until = $2, last_message_at = $3 where id = $1",
                           [c["id"], self._at(TAKEOVER_MINUTES * 60_000), self._at()])
        await self._save_message(chat.q, c["id"], "staff")
        # On the lead's history once per take-over, not per message.
        if c["lead_id"] and not self._paused(c):
            await self._log_lead(chat, "whatsapp.staff_replied", c["lead_id"], minutes=TAKEOVER_MINUTES)

    async def _message(self, chat, parts, answered):
        """One customer turn -> the replies to send."""
        limited = await self._open_conversation(chat)
        q, c, channel = chat.q, chat.conversation, chat.channel
        earlier = await q.query(
            "select sender, body from wa_messages where conversation_id = $1 and body is not null order by id desc limit 10", [c["id"]])
        for p in parts:
            await self._save_message(q, c["id"], "customer", None if p["kind"] == "other" else p.get("text"), kind=p["kind"])

        if self._paused(c):  # staff are answering: keep the lead up to date, say nothing
            text = Incoming(parts).text
            turn = {"replies": [], "source": "paused", "language": c["language"], "state": c["state"],
                    "lead": {"append": text} if text else {}, "aiReply": False}
        elif answered and not limited and channel["state"] == "on":
            turn = {**answered, "state": {**(c["state"] or {}), **answered["state"]}}
        else:
            turn = await self.agent.turn(Incoming(
                parts, business={"id": chat.business, "name": channel["name"]}, state=c["state"] or {}, language=c["language"],
                history=[{"from": m["sender"], "text": m["body"]} for m in reversed(earlier)], push_name=chat.name,
                # Fallback: staff answer this number; the assistant only says the team will reply.
                limited=limited or c["ai_replies"] >= MAX_AI_REPLIES or channel["state"] == "fallback"), q)

        lead_id = await self._apply_lead(chat, turn["lead"])
        state = await self._hand_off(chat, turn, lead_id)
        for text in turn["replies"]:
            await self._save_message(q, c["id"], "agent", text, source=turn["source"])
        # The customer asked for a person: stay quiet while the team picks it up.
        pause = self._at(TAKEOVER_MINUTES * 60_000) if turn.get("pause") else None
        await q.query(
            """update wa_conversations
                  set state = $2, language = $3, ai_replies = ai_replies + $4, lead_id = coalesce($5, lead_id),
                      customer_name = coalesce($6, customer_name), last_message_at = $7, paused_until = coalesce($8, paused_until)
                where id = $1""",
            [c["id"], json.dumps(state or {}), turn["language"], len(turn["replies"]) if turn["aiReply"] else 0, lead_id,
             turn["lead"].get("name"), self._at(), pause])
        return turn["replies"]

    # ---------- conversation and limits ----------

    def _paused(self, conversation):
        until = conversation["paused_until"]
        return bool(until) and until > datetime.fromtimestamp(self.now() / 1000, UTC)

    async def _open_conversation(self, chat):
        """The customer's open conversation, or a new one (counted when under the limit). True when over the limit."""
        q, channel = chat.q, chat.channel
        rows = await q.query(
            """select * from wa_conversations where channel_id = $1 and customer_phone = $2 and last_message_at > $3
                order by last_message_at desc limit 1""", [channel["id"], chat.customer, self._at(-GAP_MS)])
        if rows:
            chat.conversation = rows[0]
            return bool((rows[0]["state"] or {}).get("limited"))

        cycle = cycle_for(today_in(channel["time_zone"], self.now()), channel["billing_day"])
        cap = channel["monthly_limit"]
        limit = cap if cap is not None else channel["allowances"].get("waConversations")
        [count] = await q.query(
            """select count(*) as used from usage_events where business_id = $1 and kind = 'wa_conversation'
                  and (occurred_at at time zone $2)::date between $3 and $4""",
            [chat.business, channel["time_zone"], cycle["start"], cycle["end"]])
        used = count["used"]
        limited = limit is not None and used >= limit
        # The previous conversation's lead carries on, so one customer does not fill the tracker.
        previous = await q.query(
            """select lead_id from wa_conversations c join leads l on l.id = c.lead_id
                where c.channel_id = $1 and c.customer_phone = $2 and l.status <> 'closed'
                order by c.last_message_at desc limit 1""", [channel["id"], chat.customer])
        [chat.conversation] = await q.query(
            """insert into wa_conversations (business_id, channel_id, customer_phone, customer_name, state, lead_id, started_at,
                                             last_message_at)
               values ($1, $2, $3, $4, $5, $6, $7, $7) returning *""",
            [chat.business, channel["id"], chat.customer, clip(chat.name, 100) if chat.name else None,
             {"limited": True} if limited else {}, previous[0]["lead_id"] if previous else None, self._at()])
        if not limited:
            await q.query(
                """insert into usage_events (business_id, channel_kind, kind, quantity, occurred_at, provider_event_id, session_id)
                   values ($1, 'whatsapp', 'wa_conversation', 1, $2, $3, $3)""",
                [chat.business, self._at(), f"wa:{chat.conversation['id']}"])
            used += 1
        if limit:
            for action, at in (("usage.warning", limit * WARN_RATIO), ("usage.cap_reached", limit)):
                if used >= at:
                    await log_once_per_cycle(q, action, chat.business, entity_type="channel", entity_id=channel["id"], level="warning",
                                             kind="wa_conversation", used=used, limit=limit, cycleStart=cycle["start"],
                                             cycleEnd=cycle["end"])
        return limited

    async def _save_message(self, q, conversation_id, sender, body=None, kind="text", source=None):
        await q.query(
            """insert into wa_messages (conversation_id, direction, sender, kind, body, source, created_at)
               values ($1, $2, $3, $4, $5, $6, $7)""",
            [conversation_id, "in" if sender == "customer" else "out", sender, kind, None if body is None else clip(body, 4000),
             source, self._at()])

    # ---------- the lead ----------

    async def _log_lead(self, chat, action, lead_id, **details):
        """No personal data: ids, reasons and field names only."""
        await log_activity(chat.q, action, chat.business, tenant_id=chat.channel["tenant_id"], entity_type="lead", entity_id=lead_id,
                           **details)

    async def _alert(self, chat, kind, lead_id):
        await enqueue_notifications(chat.q, await staff_of(chat.q, chat.business), kind, lead_id, chat.business)
        chat.alerts = True

    def _due(self, chat):
        return next_business_day(today_in(chat.channel["time_zone"], self.now()))

    async def _apply_lead(self, chat, change):
        """Creates or updates the conversation's lead from what the agent collected. Returns the lead's id."""
        if joined := await self._join_known_lead(chat, change):
            return joined
        q, c = chat.q, chat.conversation
        name = clip(change["name"].strip(), 100) if change.get("name") else None
        if not c["lead_id"]:
            request = (change.get("request") or "").strip() or (change.get("append") or "").strip()
            if not request:
                return None
            [lead] = await q.query(
                """insert into leads (business_id, channel, contact_name, contact_phone, request, status, next_action, due_date)
                   values ($1, 'whatsapp', $2, $3, $4, 'new', $5, $6) returning id""",
                [chat.business, name or (clip(chat.name, 100) if chat.name else f"WhatsApp +{chat.customer}"), f"+{chat.customer}",
                 clip(request, 1000), change.get("nextAction") or REPLY_NEXT, self._due(chat)])
            await self._log_lead(chat, "lead.created", lead["id"], channel="whatsapp", conversationId=c["id"])
            if chat.note:
                await add_note(q, lead["id"], chat.note)
            await self._alert(chat, "lead.new", lead["id"])
            return lead["id"]

        rows = await q.query("select id, contact_name, contact_email, request, next_action from leads where id = $1 for update",
                             [c["lead_id"]])
        if not rows:
            return None
        [lead] = rows
        new = {}
        if name and name != lead["contact_name"]:
            new["contact_name"] = name
        for said in (change.get("request"), change.get("append")):
            if said and said.strip() not in lead["request"]:
                new["request"] = clip(f"{lead['request']}\n{said.strip()}", 1000)
                break
        if change.get("email") and not lead["contact_email"]:
            new["contact_email"] = change["email"]
        if change.get("nextAction") and change["nextAction"] != lead["next_action"]:
            new["next_action"] = change["nextAction"]
        if new:
            columns = ", ".join(f"{column} = ${i}" for i, column in enumerate(new, 2))
            await q.query(f"update leads set {columns}, updated_at = now(), version = version + 1 where id = $1",
                          [lead["id"], *new.values()])
            shown = {"contact_name": "name", "contact_email": "email", "request": "request", "next_action": "nextAction"}
            await self._log_lead(chat, "whatsapp.lead_updated", lead["id"], fields=[shown[column] for column in new])
        return lead["id"]

    async def _join_known_lead(self, chat, change):
        """A customer who already has an open lead with this business (from a call, the website or a form) carries on
        with that one. Returns its id, or None to go on with the conversation's own lead."""
        q, c = chat.q, chat.conversation
        await lock_customer(q, chat.business, digits(chat.customer))
        own = None
        if c["lead_id"]:
            rows = await q.query(
                """select id, ref, channel, status, owner_id, contact_name, contact_phone, contact_email, request, next_action
                     from leads where id = $1 for update""", [c["lead_id"]])
            own = rows[0] if rows else None
        # A WhatsApp profile name ("King") is not a name they gave us, so it says nothing about who they are.
        name = change.get("name")
        name = None if (name or "").strip()[:100] == (chat.name or "").strip()[:100] else name
        elsewhere = own and own["channel"] != "whatsapp"
        if elsewhere and own["contact_name"] != UNKNOWN and not pack.same_person(name, own["contact_name"]):
            # Joined by the number before they said who they are: another person, so they get a lead of their own.
            chat.note, c["lead_id"] = earlier_lead_note({**own, "other_name": True}), None
            said = await q.query("""select body from wa_messages where conversation_id = $1 and sender = 'customer' and body is not null
                                     order by created_at limit 1""", [c["id"]])
            change["request"] = change.get("request") or (said[0]["body"] if said else "Wrote on WhatsApp.")
            return None
        if own and not change.get("requestKind"):
            return own["id"] if elsewhere else None  # chat lines stay in the chat, not on another channel's request
        text = (change.get("request") or "").strip() or (change.get("append") or "").strip()
        if not text:
            return None
        if elsewhere:
            known = own
            if text in known["request"]:
                return own["id"]
        else:
            if own and own["contact_name"] != (chat.name or "").strip()[:100]:
                name = name or own["contact_name"]
            known = await same_customer(q, chat.business, [chat.customer, change.get("phone")], change.get("email"),
                                        leave_out=own["id"] if own else None,
                                        name=name)
            if not known or not known["open"]:
                if known and known.get("other_name"):
                    note = earlier_lead_note(known)
                    if not own:
                        chat.note = note  # for the lead made next
                    elif not await q.query("select 1 from notes where lead_id = $1 and body = $2", [own["id"], note]):
                        await add_note(q, own["id"], note)
                return None
            # Their WhatsApp lead is already being worked on: both stay, and point to each other.
            if own and (own["status"] != "new" or own["owner_id"]):
                mention = f"This customer has another open lead: {known['ref']}."
                if not await q.query("select 1 from notes where lead_id = $1 and body = $2", [own["id"], mention]):
                    await add_note(q, own["id"], mention)
                return None
        contact = {"name": clip(change["name"].strip(), 100) if change.get("name") else None, "phone": f"+{chat.customer}",
                   "email": change.get("email")}
        replaces = change.get("requestKind") in ("demo_request", "appointment") and known["next_action"] != DATA["COMPLAINT_NEXT_ACTION"]
        await join_lead(q, known, contact, clip(text, 1000), change.get("nextAction") or REPLY_NEXT, self._due(chat), replaces,
                        "wrote on WhatsApp")
        await self._log_lead(chat, "lead.called_again", known["id"], channel="whatsapp", conversationId=c["id"])
        if not own:
            await self._alert(chat, "lead.new", known["id"])
        elif own["id"] != known["id"]:
            # This chat's own lead, made before the customer gave their email: nothing is lost, one stays open.
            await add_note(q, known["id"], f"From WhatsApp lead {own['ref']}:\n{own['request']}")
            await add_note(q, own["id"], f"The same customer as {known['ref']}, which carries on. This lead was closed.")
            await q.query("update leads set status = 'closed', updated_at = now(), version = version + 1 where id = $1", [own["id"]])
            await self._log_lead(chat, "lead.status_changed", own["id"], **{"from": own["status"], "to": "closed"})
        return known["id"]

    async def _hand_off(self, chat, turn, lead_id):
        """Tells staff when a customer needs a person. Returns the state to save."""
        state = turn["state"]
        if not lead_id or turn["source"] not in NEEDS_PERSON or not turn["replies"]:
            return state
        last = state.get("alertedAt")
        if last and self.now() - datetime.fromisoformat(last).timestamp() * 1000 < ALERT_GAP_MS:
            return state
        await self._log_lead(chat, "whatsapp.handoff", lead_id, reason=turn["source"])
        if chat.conversation["lead_id"]:  # a new lead already sent the usual "new lead" alert
            await self._alert(chat, "lead.waiting", lead_id)
        return {**state, "alertedAt": self._at()}


# ---------- Deskavo's own WhatsApp number ----------


class SiteDesk:
    """On the number of Deskavo's own business customers get the same agent as the chat on the website: answers about
    Deskavo, plans and prices, and books a demo or an appointment. Each customer is one lead; a demo request goes onto
    that lead, or onto the open lead they already have from a call or the website (_join_known_lead).

    It runs before the event's transaction, because it writes its own chat rows. The event's id is its message id, so
    a repeated event gets the stored answer.
    """

    NEXT = {"demo_request": "Book the demo", "appointment": "Book the appointment", "handoff": "Reply to their question"}
    LABEL = {"demo_request": "Demo request", "appointment": "Appointment request", "handoff": "Asked for a person"}
    TITLE = {"demo_request": "Your demo request", "appointment": "Your appointment request", "handoff": "Your request"}
    OFFER_EVERY = 3  # the demo offer is a line in the website chat; in WhatsApp it comes at most every third reply
    # "demo" or "appointment" answers the offer, like the website chat's buttons.
    SHORT_ANSWERS = {
        **{f"{book}{free}demo": "I would like to book a demo" for book in ("", "book ", "book a ") for free in ("", "free ")},
        **{f"{book}appointment": "I would like to book an appointment" for book in ("", "book ", "book an ")}}

    def __init__(self, agent, site_url="https://deskavo.ca"):
        self.agent, self.business_id, self.site_url = agent, agent.business_id, site_url

    async def turn(self, event_id, customer, said, saved):
        """The same shape as the WhatsApp agent's turn, or None when it has no answer."""
        h = hashlib.sha256(f"wa:{event_id}".encode()).hexdigest()
        message_id = f"{h[:8]}-{h[8:12]}-4{h[13:16]}-8{h[17:20]}-{h[20:32]}"
        text = self.SHORT_ANSWERS.get(" ".join(said.lower().split()).rstrip(" .!")) or said[:1000]
        chat_id = saved.get("siteChatId")
        result = await self.agent.reply(chat_id, message_id, text, keep_requests=True) if chat_id else {"status": "gone"}
        if result["status"] == "gone":
            # A new chat (the last one closed after 30 quiet minutes) keeps what the customer told us.
            memory = saved.get("siteMemory")
            chat_id = await self.agent.start_chat("en", {"memory": memory} if memory else None)
            result = await self.agent.reply(chat_id, message_id, text, keep_requests=True)
        if result["status"] not in ("ok", "repeat") or not result["reply"].get("text"):
            return None
        reply, request = result["reply"], (result["requests"] or [None])[0]
        turns = (saved.get("siteTurns") or 0) + 1
        offered = bool(reply.get("offer")) and turns - (saved.get("siteOfferAt") or -self.OFFER_EVERY) >= self.OFFER_EVERY
        lines = [reply["text"]]
        if link := reply.get("link"):
            lines.append(f"{link['title']}: {urljoin(self.site_url, link['href'])}")
        if offered:
            lines += ["", f'{reply["offer"]["text"]} Reply "demo" or "appointment".']
        if request:
            lines += ["", self._summary(request, customer)]
        state = {"siteChatId": chat_id, "siteTurns": turns, "siteOfferAt": turns if offered else saved.get("siteOfferAt")}
        if result.get("memory"):
            state["siteMemory"] = result["memory"]
        return {"replies": ["\n".join(lines).strip()], "source": "booking" if request else "answer", "language": result["locale"],
                "state": {k: v for k, v in state.items() if v is not None}, "lead": self._lead(said, request), "aiReply": True}

    def _summary(self, request, customer):
        """What the customer gets once a request is sent: every detail, one per line."""
        p, kind = request["payload"], request["kind"]
        rows = {
            "Name": p.get("name"),
            "Email": p.get("email"),
            "Mobile": p.get("phone") or f"+{customer}",
            "WhatsApp": f"+{customer}",
            "Business": p.get("businessName"),
            "Preferred day and time": p.get("preferredTime"),
            "Status": "With the team" if kind == "handoff" else "Waiting for the team to confirm the time",
        }
        return "\n".join([f"*{self.TITLE[kind]}*", *(f"• *{k}:* {v}" for k, v in rows.items() if v),
                          "Reply here if anything needs changing."])

    def _lead(self, said, request):
        if not request:
            return {"append": said}
        p, kind = request["payload"], request["kind"]
        given = {"email": p.get("email"), "phone": p.get("phone"), "business": p.get("businessName"), "prefers": p.get("preferredTime")}
        details = ", ".join(f"{label} {v}" for label, v in given.items() if v)
        return {"append": said, "requestKind": kind, "email": p.get("email"), "phone": p.get("phone"), "name": p.get("name"),
                "request": f"{self.LABEL[kind]}{f': {details}' if details else ''}", "nextAction": self.NEXT[kind]}
