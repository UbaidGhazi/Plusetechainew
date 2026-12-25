"""Postgres. The same SQL as the first (JavaScript) server, with $1, $2 placeholders.

query(sql, params) -> list of dict rows
together([(sql, params), ...]) -> reads that do not wait for each other, sent at once on one connection
transaction() -> async with; .query on the transaction
"""

import asyncio
import json
from contextlib import asynccontextmanager
from datetime import date, datetime
from pathlib import Path
from urllib.parse import parse_qsl, quote, unquote, urlencode, urlsplit, urlunsplit

import psycopg
from psycopg.rows import dict_row
from psycopg.types.string import TextLoader
from psycopg_pool import AsyncConnectionPool

from .clock import iso

MIGRATIONS = Path(__file__).resolve().parents[3] / "packages" / "db" / "migrations"
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}
_TLS_KEYS = {"sslmode", "sslrootcert", "sslcert", "sslkey", "ssl", "uselibpqcompat"}


def to_param(v):
    """Every value goes as text and Postgres works out the type from the query, as the first server did."""
    if v is None or isinstance(v, str):
        return v
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (datetime, date)):
        return iso(v)
    if isinstance(v, dict):
        return json.dumps(v)
    if isinstance(v, (list, tuple)):
        return "{" + ",".join(_array_item(x) for x in v) + "}"
    return str(v)


def _array_item(v):
    if v is None:
        return "NULL"
    if isinstance(v, (list, tuple)):
        return to_param(v)
    return '"' + to_param(v).replace("\\", "\\\\").replace('"', '\\"') + '"'


def connection_url(url: str, ca_file: str | None = None) -> str:
    """A database on another machine is always reached over TLS with its certificate checked."""
    parts = urlsplit(url)
    query = [(k, v) for k, v in parse_qsl(parts.query) if k not in _TLS_KEYS]
    if parts.hostname in LOCAL_HOSTS or not parts.hostname:
        query.append(("sslmode", "disable"))
    else:
        query += [("sslmode", "verify-full"), ("sslrootcert", ca_file or "system")]
    # Postgres' own client ends the password at the first "@"; a password may hold one, so it is written as %40.
    login, at, host = parts.netloc.rpartition("@")
    login = ":".join(quote(unquote(part), safe="") for part in login.split(":", 1))
    return urlunsplit(parts._replace(netloc=login + at + host, query=urlencode(query)))


class Queries:
    """Queries on one connection."""

    def __init__(self, conn):
        self._conn = conn

    async def query(self, sql: str, params=()):
        cur = await self._conn.execute(sql, [to_param(p) for p in params])
        return await cur.fetchall() if cur.description else []

    async def exec(self, script: str):
        """Several statements at once, without parameters."""
        await self._conn.execute(script)


class Db:
    def __init__(self, pool):
        self._pool = pool

    @asynccontextmanager
    async def _connection(self):
        for wait in (0.25, 1, None):
            try:
                conn = await self._pool.getconn()
                break
            except psycopg.OperationalError:  # nothing has run yet, so trying again is safe
                if wait is None:
                    raise
                await asyncio.sleep(wait)
        try:
            yield conn
        finally:
            await self._pool.putconn(conn)

    async def query(self, sql: str, params=()):
        async with self._connection() as conn:
            return await Queries(conn).query(sql, params)

    async def exec(self, script: str):
        async with self._connection() as conn:
            await Queries(conn).exec(script)

    async def together(self, reads):
        async with self._connection() as conn:
            async with conn.pipeline():
                cursors = [await conn.execute(sql, [to_param(p) for p in params]) for sql, params in reads]
                return [await cur.fetchall() for cur in cursors]

    @asynccontextmanager
    async def transaction(self):
        async with self._connection() as conn:
            async with conn.transaction():
                yield Queries(conn)

    async def close(self):
        await self._pool.close()


async def _configure(conn):
    conn.adapters.register_loader("uuid", TextLoader)


async def open_db(url: str, ca_file: str | None = None, max_size: int = 10) -> Db:
    pool = AsyncConnectionPool(
        connection_url(url, ca_file),
        min_size=0,
        max_size=max_size,
        max_idle=300,  # a new TLS connection takes long from far away: keep the ones we have for a while
        timeout=10,
        open=False,
        configure=_configure,
        kwargs={
            "autocommit": True,
            "row_factory": dict_row,
            "cursor_factory": psycopg.AsyncRawCursor,
            "connect_timeout": 8,
            "options": "-c timezone=UTC",
        },
    )
    await pool.open()
    return Db(pool)


async def migrate(db: Db, folder: Path = MIGRATIONS):
    """Applies NNN_name.sql in order, each in its own transaction; files already applied are skipped."""
    await db.exec(
        "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())"
    )
    done = {r["name"] for r in await db.query("select name from schema_migrations")}
    applied = []
    for file in sorted(folder.glob("[0-9][0-9][0-9]_*.sql")):  # noqa: ASYNC240 - once, before the server starts
        if file.name in done:
            continue
        async with db.transaction() as tx:
            await tx.exec(file.read_text(encoding="utf-8"))
            await tx.query("insert into schema_migrations (name) values ($1)", [file.name])
        applied.append(file.name)
    # Row level security without policies on every table: only this server, the tables' owner, reads them.
    for row in await db.query(
        """select c.oid::regclass::text as name from pg_class c
            where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity
              and pg_get_userbyid(c.relowner) = current_user"""
    ):
        await db.exec(f"alter table {row['name']} enable row level security")
    return applied
