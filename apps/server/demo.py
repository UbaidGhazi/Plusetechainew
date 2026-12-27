"""python demo.py: the server on a throwaway Postgres with sample data, for trying things and for the browser tests
(apps/web/playwright.config.js). Everyone signs in with the password "demo". No phone or email service is called, and no AI
either, unless DEMO_AI=1: then the chat and the browser's test call use the AI keys in .env (billed as usual), and card
payments its Stripe test keys."""

import json
import os
import subprocess
import tempfile
from contextlib import contextmanager
from dataclasses import replace
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

import httpx
import pixeltable_pgserver

from app.__main__ import read_env_file, run, serve, set_up_logs, settings_from_env
from app.agents.models import AiError, LocalEmbeddings
from app.agents.site.knowledge import Knowledge, ensure_local_knowledge
from app.background import log
from app.db import migrate, open_db

ROOT = Path(__file__).resolve().parents[2]
PULSE = "00000062-0000-4000-8000-000000000001"  # Deskavo's own business in the sample data
DEMO = ("demo", "JBSWY3DPEHPK3PXP")  # DEV_AUTH in packages/db/src/seed-data.js: made up, for sample data only
AI_KEYS = ("DEEPGRAM_API_KEY", "GEMINI_API_KEY", "GEMINI_MODEL", "GROQ_API_KEY", "VOICE_WEBHOOK_SECRET",
           "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET")
LIMITS = {k: v for k, v in os.environ.items() if k.endswith("_RATE_LIMIT_MAX") or k in ("PY_API_PORT", "PATH", "AGENT_PACK")}


@contextmanager
def private_postgres():
    with tempfile.TemporaryDirectory(prefix="deskavo-pg-", ignore_cleanup_errors=True) as folder:
        server = pixeltable_pgserver.get_server(folder)
        try:
            yield server.get_uri()
        finally:
            server.cleanup()


def database(uri, name):
    return urlunsplit(urlsplit(uri)._replace(path=f"/{name}"))


async def fill_with_samples(db):
    await migrate(db)
    out = subprocess.run(["node", "scripts/export-seed.js", "sample"], cwd=ROOT, capture_output=True, check=True)  # noqa: ASYNC221
    async with db.transaction() as tx:
        for sql, params in json.loads(out.stdout):
            await tx.query(sql, params)


async def broken(message, faqs):
    raise RuntimeError("CHAT_PROVIDER=broken")


async def main():
    set_up_logs()
    # One folder per port: a Postgres left running by a demo that was killed is used again, with a new database.
    uri = pixeltable_pgserver.get_server(Path(tempfile.gettempdir()) / f"deskavo-demo-{LIMITS.get('PY_API_PORT', '3002')}").get_uri()
    admin = await open_db(uri)
    await admin.exec("drop database if exists demo with (force)")
    await admin.exec("create database demo")
    await admin.close()
    db = await open_db(database(uri, "demo"))
    try:
        await fill_with_samples(db)
        env = {**LIMITS, "INQUIRY_BUSINESS_ID": PULSE}
        if os.environ.get("DEMO_AI") == "1":
            read_env_file(ROOT / ".env")
            env |= {k: os.environ[k] for k in AI_KEYS if os.environ.get(k)} | {"SITE_AGENT_AI": "gemini", "DEV_SKIP_MFA": "true"}
        async with httpx.AsyncClient() as http:
            settings = replace(settings_from_env(env, db, http), demo_sign_in=DEMO)
            if os.environ.get("CHAT_PROVIDER") == "broken":
                settings.faq_answer = broken
            try:
                await ensure_local_knowledge(Knowledge(db, settings.site_embeddings), PULSE)
            except AiError as err:  # Google's daily limit: the site still starts, and the chat searches by words
                log.warning("demo: Gemini search is off (%s)", err)
                settings.site_embeddings = LocalEmbeddings()
                await ensure_local_knowledge(Knowledge(db, settings.site_embeddings), PULSE)
            await serve(LIMITS, settings)
    finally:
        await db.close()


if __name__ == "__main__":
    run(main())
