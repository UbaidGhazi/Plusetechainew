"""Saved chats (migration 012). Everything about a chat lives in Postgres, so a chat survives a restart.

A turn runs in three parts, so the AI call never holds a database lock:
  1. read: the chat, its limits, and whether this message ID was already answered
  2. think: the caller's turn function works out the reply and the next state (the graph)
  3. write, in one statement: the message and reply, the new state, and any outbox work. The state is saved only
     if nobody saved another turn meanwhile (version check); otherwise the turn is refused as busy.

The same message ID with the same text returns the saved reply; with other text it is refused.
"""

import json

from ...clock import iso, ms, now_ms

CHAT_TURN_LIMIT = 30  # visitor messages in one chat
CHAT_IDLE_MS = 30 * 60_000  # a chat closes after 30 minutes without a message
CHAT_RETENTION_DAYS = 30  # chats and their messages are deleted after this

_OPEN_CHAT = """select id, business_id, locale, state, turns, version, last_seen_at, delete_after
                  from agent_chats where id = $1 and business_id = $2"""
_SAVED_REPLY = "select visitor_text, reply from agent_messages where chat_id = $1 and message_id = $2"


def _repeat(saved, text):
    return {"status": "repeat", "reply": saved["reply"]} if saved["visitor_text"] == text else {"status": "conflict"}


class ChatStore:
    def __init__(self, db, now=now_ms):
        self.db, self.now = db, now

    async def start_chat(self, business_id, locale="en", state=None):
        """A new chat; its id. state: what it starts with (WhatsApp carries the visitor's memory into a new chat)."""
        t = self.now()
        [row] = await self.db.query(
            """insert into agent_chats (business_id, locale, state, created_at, last_seen_at, delete_after)
               values ($1, $2, $3, $4, $4, $5) returning id""",
            [business_id, locale, json.dumps(state or {}), iso(t), iso(t + CHAT_RETENTION_DAYS * 86_400_000)],
        )
        return row["id"]

    def _still_open(self, rows):
        t = self.now()
        chat = rows[0] if rows else None
        return chat if chat and ms(chat["last_seen_at"]) + CHAT_IDLE_MS > t and ms(chat["delete_after"]) > t else None

    async def open_chat(self, chat_id, business_id):
        """The chat if it is still open for this business, else None."""
        return self._still_open(await self.db.query(_OPEN_CHAT, [chat_id, business_id]))

    async def run_turn(self, chat_id, business_id, message_id, text, turn):
        """One visitor message. await turn(state) -> {"reply", "state", "locale"?, "outbox"?: [{kind, payload}]}.
        Returns {"status": "ok" | "repeat", "reply"} or {"status": "gone" | "conflict" | "limit" | "busy"}."""
        # Two waits on the database per message: one read before thinking, one write after.
        found, saved = await self.db.together([(_OPEN_CHAT, [chat_id, business_id]), (_SAVED_REPLY, [chat_id, message_id])])
        chat = self._still_open(found)
        if not chat:
            return {"status": "gone"}
        if saved:
            return _repeat(saved[0], text)
        if chat["turns"] >= CHAT_TURN_LIMIT:
            return {"status": "limit"}

        result = await turn(chat["state"])

        # One statement, so all of it is saved or none. Nothing is written when the version moved on.
        rows = await self.db.query(
            """with chat as (
                 update agent_chats set state = $3, locale = $4, turns = turns + 1, version = version + 1, last_seen_at = $5
                  where id = $1 and version = $2 returning id, business_id, turns
               ), message as (
                 insert into agent_messages (chat_id, message_id, position, visitor_text, reply, created_at)
                 select id, $6::uuid, turns, $7, $8::jsonb, $5 from chat
               ), work as (
                 insert into agent_outbox (chat_id, business_id, kind, payload, created_at, due_at)
                 select chat.id, chat.business_id, w->>'kind', w->'payload', $5, $5 from chat, jsonb_array_elements($9::jsonb) w
                 on conflict (chat_id, kind) do nothing
               )
               select turns from chat""",
            [chat_id, chat["version"], json.dumps(result.get("state") or {}), result.get("locale") or chat["locale"],
             iso(self.now()), message_id, text, json.dumps(result["reply"]), json.dumps(result.get("outbox") or [])],
        )
        if rows:
            return {"status": "ok", "reply": result["reply"]}
        # Another message was saved while this one was thinking; perhaps this same one, sent twice.
        again = await self.db.query(_SAVED_REPLY, [chat_id, message_id])
        return _repeat(again[0], text) if again else {"status": "busy"}

    async def transcript(self, chat_id):
        """The chat's messages, oldest first."""
        return await self.db.query(
            "select position, visitor_text, reply, created_at from agent_messages where chat_id = $1 order by position", [chat_id])

    async def purge_expired(self):
        """Deletes chats past their retention date; their messages and outbox rows go with them."""
        return len(await self.db.query("delete from agent_chats where delete_after <= $1 returning id", [iso(self.now())]))
