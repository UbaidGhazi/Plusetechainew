"""Times are milliseconds since 1970, and leave the server as JavaScript writes them (2026-12-25T10:00:00.000Z)."""

import time
from datetime import UTC, date, datetime


def now_ms() -> int:
    return time.time_ns() // 1_000_000


def iso(value) -> str:
    """Milliseconds, a datetime or a date -> ISO text in UTC."""
    if isinstance(value, (int, float)):
        value = datetime.fromtimestamp(value / 1000, UTC)
    elif not isinstance(value, datetime):
        assert isinstance(value, date)
        return f"{value.isoformat()}T00:00:00.000Z"
    return value.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def ms(value: datetime) -> int:
    return round(value.timestamp() * 1000)
