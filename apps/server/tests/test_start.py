"""python -m app, as the service runs it: settings from the environment, timers, and a clean stop."""

import asyncio
import json
import os
import socket
import subprocess
import sys
import time

import httpx
import pytest

from app.__main__ import MAIL_PREVIEW, jobs, phone_agent_from_env, read_env_file, settings_from_env
from app.agents.phone.phones import Telnyx, Twilio
from app.faq_chat import answer_faq
from app.main import build_app
from demo import database

from .conftest import PULSE

NODE_ENV_ONLY = dict(os.environ)
KEY = "A" * 43 + "="
PHONE = {"DEEPGRAM_API_KEY": "d", "GEMINI_API_KEY": "g", "VOICE_WEBHOOK_SECRET": "s"}


def test_the_phone_agent_needs_its_keys():
    assert phone_agent_from_env({}, None) is None
    assert phone_agent_from_env({**PHONE, "GEMINI_API_KEY": ""}, None) is None
    agent = phone_agent_from_env({**PHONE, "TELNYX_API_KEY": "t", "TELNYX_PUBLIC_KEY": KEY, "VOICE_BLOCKED_NUMBERS": "+1 555 010 0100, ,x",
                                  "VOICE_MAX_CALL_MINUTES": "1"}, None)
    assert isinstance(agent.phone, Telnyx) and agent.blocked_numbers == ("+15550100100",) and agent.max_seconds == 120
    assert phone_agent_from_env({**PHONE, "TELNYX_API_KEY": "t", "TELNYX_PUBLIC_KEY": KEY.rstrip("=")}, None).phone  # often copied so
    assert phone_agent_from_env({**PHONE, "TELNYX_API_KEY": "t", "TELNYX_PUBLIC_KEY": "bad"}, None).phone is None  # calls stay off
    assert isinstance(phone_agent_from_env({**PHONE, "TWILIO_ACCOUNT_SID": "a", "TWILIO_AUTH_TOKEN": "b"}, None).phone, Twilio)


def test_the_settings_file_is_read_as_node_reads_it(tmp_path, monkeypatch):
    file = tmp_path / "api.env"
    file.write_text("# T_A=no\nT_A=\nT_B=one # why\nT_C='a # b' # why\nT_D=file\nT_A=postgres://x/y?z=1\nT_E=\n", encoding="utf-8")
    monkeypatch.setattr(os, "environ", {"T_D": "real"})
    read_env_file(file)
    assert os.environ == {"T_A": "postgres://x/y?z=1", "T_B": "one", "T_C": "a # b", "T_D": "real", "T_E": ""}
    env = {k: v for k, v in os.environ.items() if k != "T_D"} | {"T_D": "file"}
    out = subprocess.run(["node", f"--env-file={file}", "-p", "JSON.stringify(process.env)"], capture_output=True, env=NODE_ENV_ONLY)
    assert {k: v for k, v in json.loads(out.stdout).items() if k.startswith("T_")} == env


async def test_settings_and_jobs(db):
    env = {"INQUIRY_BUSINESS_ID": PULSE, "NODE_ENV": "production", "DEV_SKIP_MFA": "true", "TRUST_PROXY": "1", "APP_ORIGIN": "https://a.test, ",
           "LEAD_ALERT_EMAIL": "team@a.test", "SMTP_USER": "u", "SMTP_PASS": "p", "SITE_AGENT_AI": "gemini", "GEMINI_API_KEY": "g"}
    s = settings_from_env(env, db, None)
    assert s.secure_cookies and not s.skip_codes and s.demo_sign_in is None and s.trust_proxy == 1 and s.allowed_origins == ("https://a.test",)
    assert s.faq_answer is not answer_faq and settings_from_env({**env, "SITE_AGENT_AI": ""}, db, None).faq_answer is answer_faq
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
    check = await asyncio.to_thread(subprocess.run, [sys.executable, "-m", "app", "--check"], env=env, capture_output=True)
    assert check.returncode == 0 and b"are fine" in check.stdout
    bad = {**env, "TELNYX_API_KEY": "t", "TELNYX_PUBLIC_KEY": "bad"}
    check = await asyncio.to_thread(subprocess.run, [sys.executable, "-m", "app", "--check"], env=bad, capture_output=True)
    assert check.returncode == 1 and b"phone line would be off" in check.stderr
    lost = {**env, **PHONE, "TELNYX_API_KEY": "t", "TELNYX_PUBLIC_KEY": KEY, "VOICE_PUBLIC_URL": "https://app.deskavo.invalid"}
    check = await asyncio.to_thread(subprocess.run, [sys.executable, "-m", "app", "--check"], env=lost, capture_output=True)
    assert check.returncode == 1 and b"every phone call would fail" in check.stderr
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
