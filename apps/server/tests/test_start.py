"""python -m app, as the service runs it: settings from the environment, timers, and a clean stop."""

import asyncio
import os
import socket
import subprocess
import sys
import time

import httpx
import pytest

from app.__main__ import MAIL_PREVIEW, jobs, phone_agent_from_env, settings_from_env
from app.agents.phone.phones import Telnyx, Twilio
from app.main import build_app
from demo import database

from .conftest import PULSE

KEY = "A" * 43 + "="
PHONE = {"DEEPGRAM_API_KEY": "d", "GEMINI_API_KEY": "g", "VOICE_WEBHOOK_SECRET": "s"}


def test_the_phone_agent_needs_its_keys():
    assert phone_agent_from_env({}, None) is None
    assert phone_agent_from_env({**PHONE, "GEMINI_API_KEY": ""}, None) is None
    agent = phone_agent_from_env({**PHONE, "TELNYX_API_KEY": "t", "TELNYX_PUBLIC_KEY": KEY, "VOICE_BLOCKED_NUMBERS": "+1 555 010 0100, ,x",
                                  "VOICE_MAX_CALL_MINUTES": "1"}, None)
    assert isinstance(agent.phone, Telnyx) and agent.blocked_numbers == ("+15550100100",) and agent.max_seconds == 120
    assert phone_agent_from_env({**PHONE, "TELNYX_API_KEY": "t", "TELNYX_PUBLIC_KEY": "bad"}, None).phone is None  # calls stay off
    assert isinstance(phone_agent_from_env({**PHONE, "TWILIO_ACCOUNT_SID": "a", "TWILIO_AUTH_TOKEN": "b"}, None).phone, Twilio)


async def test_settings_and_jobs(db):
    env = {"INQUIRY_BUSINESS_ID": PULSE, "NODE_ENV": "production", "DEV_SKIP_MFA": "true", "TRUST_PROXY": "1", "APP_ORIGIN": "https://a.test, ",
           "LEAD_ALERT_EMAIL": "team@a.test", "SMTP_USER": "u", "SMTP_PASS": "p", "SITE_AGENT_AI": "gemini", "GEMINI_API_KEY": "g"}
    s = settings_from_env(env, db, None)
    assert s.secure_cookies and not s.skip_codes and s.demo_sign_in is None and s.trust_proxy == 1 and s.allowed_origins == ("https://a.test",)
    assert s.site_chat and not s.whatsapp_chat and s.lead_mailer.sender.name == "smtp" == s.account_sender.name
    for _, work, _what in jobs(build_app(s).state):
        await work()
    s = settings_from_env({**env, "SMTP_PASS": ""}, db, None)  # no emails, and the server still starts
    assert s.lead_mailer is None and s.account_sender is None
    with pytest.raises(ValueError):
        settings_from_env({**env, "GEMINI_API_KEY": ""}, db, None)
    assert MAIL_PREVIEW.parent.name == ".data"


async def test_it_starts_answers_and_stops(postgres):
    admin, uri = postgres
    await admin.exec("create database started template seeded")
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    env = {**{k: v for k, v in os.environ.items() if k in ("PATH", "SYSTEMROOT", "TEMP", "TMP", "HOME", "USERPROFILE")},
           "DATABASE_URL": database(uri, "started"), "INQUIRY_BUSINESS_ID": PULSE, "PY_API_PORT": str(port), **PHONE}
    server = subprocess.Popen(  # noqa: ASYNC220
        [sys.executable, "-m", "app"], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    try:
        async with httpx.AsyncClient(base_url=f"http://127.0.0.1:{port}") as http:
            end = time.monotonic() + 30
            while True:
                try:
                    assert (await http.get("/api/health")).json() == {"status": "ok"}
                    break
                except httpx.TransportError:
                    assert server.poll() is None and time.monotonic() < end, server.stdout.read().decode() if server.poll() is not None else "slow"
                    await asyncio.sleep(0.2)
            assert (await http.get("/api/me")).status_code == 401
            # The demo password is never accepted here.
            assert (await http.post("/api/auth/login", json={"email": "a@harbour.test", "password": "demo"})).status_code == 401
    finally:
        server.terminate()
        out = (await asyncio.to_thread(server.communicate))[0].decode()
    assert '"phone agent": "browser test phone only"' in out and "Traceback" not in out
