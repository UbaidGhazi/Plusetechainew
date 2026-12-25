"""The chat agent on Deskavo's own public pages (docs/agent.md, step 6). Public, rate limited per address, our own
pages only (the usual Origin check). The business is the server's, never taken from the browser.

POST /api/agent/messages  { chatId?, messageId, text }
POST /api/agent/files     { chatId?, messageId, name, mime, data }: read once by the AI, never saved
POST /api/agent/voice     { mime, data } -> { text, language }: the browser then sends the words as a message

Without chatId, or when the chat has ended, a new chat starts and its id comes back. The same messageId again
returns the saved reply. Messages are never logged.

200 { state: "ok", chatId, reply }   200 { state: "limit", chatId }   409 same message ID with other text, or two at once
"""

import re
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Request

from ..auth.guard import Caller, guard
from ..errors import ApiError
from ..forms import Strict, text

MAX_BASE64 = 7 * 1024 * 1024  # a 5 MB file
router = APIRouter()

Base64 = text(1, MAX_BASE64, "The file did not arrive whole.", "That file is too large.", pattern=r"[A-Za-z0-9+/]+={0,2}")


class Message(Strict):
    chatId: UUID | None = None
    messageId: UUID
    text: text(1, 1000, "Type a message.")


class File(Strict):
    chatId: UUID | None = None
    messageId: UUID
    name: text(1, 120, "Name the file.")
    mime: Literal["image/png", "image/jpeg", "image/webp", "application/pdf", "text/plain"]
    data: Base64


class Voice(Strict):
    mime: text(1, 80, "Send a recording.", pattern=r"audio/(webm|ogg|mp4|mpeg|wav)\b.*")
    data: Base64


async def _answer(request: Request, body, words, file=None):
    agent = request.app.state.site_agent
    locale = "fr" if re.match(r"\s*fr\b", request.headers.get("accept-language", ""), re.I) else "en"
    chat_id = str(body.chatId) if body.chatId else await agent.start_chat(locale)
    result = await agent.reply(chat_id, str(body.messageId), words, file)
    if result["status"] == "gone":
        chat_id = await agent.start_chat(locale)
        result = await agent.reply(chat_id, str(body.messageId), words, file)
    match result["status"]:
        case "ok" | "repeat":
            return {"state": "ok", "chatId": chat_id, "reply": result["reply"]}
        case "limit":
            return {"state": "limit", "chatId": chat_id}
        case "busy":
            raise ApiError(409, message="Please send your message again.")
        case _:
            raise ApiError(409, message="That message was already sent with other text.")


@router.post("/api/agent/messages")
async def messages(request: Request, body: Message, _: Annotated[Caller, guard("visitor", rate="agent", max_bytes=8 * 1024)]):
    return await _answer(request, body, body.text)


@router.post("/api/agent/files")
async def files(request: Request, body: File,
                _: Annotated[Caller, guard("visitor", rate="agent_heavy", max_bytes=MAX_BASE64 + 4 * 1024)]):
    return await _answer(request, body, f"Attached a file: {body.name}", {"name": body.name, "mime": body.mime, "data": body.data})


@router.post("/api/agent/voice")
async def voice(request: Request, body: Voice,
                _: Annotated[Caller, guard("visitor", rate="agent_heavy", max_bytes=MAX_BASE64 + 4 * 1024)]):
    heard = await request.app.state.site_agent.hear(body.mime, body.data)
    if not heard:
        raise ApiError(503, code="voice_unavailable", message="Voice is not available right now. Please type your question.")
    return {"text": heard["text"][:1000], "language": heard["language"]}
