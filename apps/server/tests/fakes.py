"""Stand-in for Deepgram's socket: no network, no key."""

import asyncio
import json


class FakeAgent:
    def __init__(self):
        self.sent, self.closed, self._inbox = [], False, asyncio.Queue()

    async def send(self, data):
        self.sent.append(data if isinstance(data, bytes) else json.loads(data))

    async def close(self):
        if not self.closed:
            self.closed = True
            self._inbox.put_nowait(None)

    def says(self, *messages):
        for m in messages:
            self._inbox.put_nowait(m if isinstance(m, bytes) else json.dumps(m))

    def calls(self, name, args="{}", id="f1", **more):
        self.says({"type": "FunctionCallRequest", "functions": [{"id": id, "name": name, "arguments": args, "client_side": True, **more}]})

    def __aiter__(self):
        return self

    async def __anext__(self):
        if (m := await self._inbox.get()) is None:
            raise StopAsyncIteration
        return m

    def answers(self):
        return [m for m in self.sent if isinstance(m, dict) and m["type"] == "FunctionCallResponse"]


async def until(check, seconds=10):
    async with asyncio.timeout(seconds):
        while not check():  # noqa: ASYNC110
            await asyncio.sleep(0.005)
