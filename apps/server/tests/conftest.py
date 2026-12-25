"""A private Postgres for the tests (never the real database). Each test file gets its own copy of
a migrated, seeded database."""

import asyncio
import sys
import uuid
from contextlib import asynccontextmanager

import httpx
import pytest

from app.db import open_db
from app.main import Settings, build_app
from demo import database, fill_with_samples, private_postgres

ORIGIN = "http://test"
PULSE = "00000062-0000-4000-8000-000000000001"  # Deskavo's own business in the sample data


def new_id():
    return str(uuid.uuid4())


def pytest_asyncio_loop_factories(config, item):
    # psycopg cannot use Windows' default event loop.
    return {"loop": asyncio.SelectorEventLoop if sys.platform == "win32" else asyncio.new_event_loop}


@pytest.fixture(scope="session")
async def postgres():
    with private_postgres() as uri:
        admin = await open_db(uri)
        await admin.exec("create database seeded")
        db = await open_db(database(uri, "seeded"))
        await fill_with_samples(db)
        await db.close()
        yield admin, uri
        await admin.close()


@asynccontextmanager
async def _copy(postgres):
    admin, uri = postgres
    name = f"t{uuid.uuid4().hex}"
    await admin.exec(f"create database {name} template seeded")
    db = await open_db(database(uri, name))
    yield db
    await db.close()
    await admin.exec(f"drop database {name} with (force)")


@pytest.fixture(scope="module")
async def db(postgres):
    async with _copy(postgres) as db:
        yield db


@pytest.fixture
async def db_copy(postgres):
    """A copy for one test only."""
    async with _copy(postgres) as db:
        yield db


@pytest.fixture
def client_for(db):
    """client_for(now=..., ...) -> an HTTP client for an app with these settings."""

    def make(**settings):
        app = build_app(Settings(**{"db": db, **settings}))
        client = httpx.AsyncClient(transport=httpx.ASGITransport(app, raise_app_exceptions=False), base_url=ORIGIN)
        client.app = app
        return client

    return make
