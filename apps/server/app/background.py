"""Work that nobody waits for: sending alerts, delivering requests, counting usage."""

import asyncio
import logging

log = logging.getLogger("deskavo")
_running = set()


def error_code(err) -> str:
    """A short code for logs and the database, never the message (it could hold personal data)."""
    code = getattr(err, "code", None) or getattr(err, "sqlstate", None) or getattr(err, "smtp_code", None)
    return str(code or type(err).__name__)[:100]


def start(work, what):
    """Runs a coroutine without waiting for it. A failure is logged."""

    async def run():
        try:
            await work
        except Exception as err:
            log.warning("%s failed (%s)", what, error_code(err))

    task = asyncio.create_task(run())
    _running.add(task)  # asyncio itself keeps no strong reference
    task.add_done_callback(_running.discard)
    return task


async def settle():
    """Waits for everything started so far (tests, and shutdown)."""
    while tasks := [t for t in _running if not t.done() and t.get_loop() is asyncio.get_running_loop()]:
        await asyncio.gather(*tasks)


class Delivery:
    """A queue in the database, sent by one run at a time. kick() starts a run after a change; a timer picks up retries."""

    what = "delivery"
    auto = True  # False in tests that call deliver_pending() themselves

    def __init__(self):
        self._current = None

    async def _deliver(self) -> int:
        raise NotImplementedError

    async def deliver_pending(self) -> int:
        if not self._current or self._current.done():
            self._current = asyncio.create_task(self._deliver())
        return await asyncio.shield(self._current)

    def kick(self):
        if self.auto:
            start(self.deliver_pending(), self.what)
