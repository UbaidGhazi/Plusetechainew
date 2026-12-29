"""deploy/aws/keys.py: the live keys typed in on the server."""

import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location("keys", Path(__file__).parents[3] / "deploy/aws/keys.py")
keys = importlib.util.module_from_spec(spec)
spec.loader.exec_module(keys)

ADDRESS = "https://a.test/api/stripe/events"


def test_only_the_named_settings_change():
    text = "A=1\n# STRIPE_SECRET_KEY=no\nSTRIPE_SECRET_KEY=old\nB=2"
    out = keys.with_values(text, {"STRIPE_SECRET_KEY": r"new\1", "OPENAI_API_KEY": "k"})
    assert keys.with_values("K=a\nB=2\nK=b\n", {"K": "c"}) == "K=c\nB=2\nK=c\n"  # a setting written twice: both change
    assert out == "A=1\n# STRIPE_SECRET_KEY=no\nSTRIPE_SECRET_KEY=new\\1\nB=2\nOPENAI_API_KEY=k\n"


def test_a_wrong_kind_of_key_is_asked_again(monkeypatch):
    typed = iter(["sk_test_" + "a" * 20, " rk_live_" + "a" * 20 + " "])
    monkeypatch.setattr(keys.getpass, "getpass", lambda _: next(typed))
    assert keys.ask("Stripe", "sk_live_|rk_live_") == "rk_live_" + "a" * 20
    typed = iter(["two words", "b" * 40])
    assert keys.ask("Deepgram key", "") == "b" * 40


def test_payments_go_live_only_when_stripe_is_ready(monkeypatch):
    def stripe(account, hooks):
        monkeypatch.setattr(keys, "get", lambda url, key: account if url.endswith("/account") else hooks)
        return keys.stripe_problem("k", ADDRESS)

    hook = {"url": ADDRESS, "status": "enabled", "enabled_events": sorted(keys.EVENTS)}
    ready = (200, {"charges_enabled": True})
    assert stripe(ready, (200, {"data": [hook]})) is None and stripe((403, {}), (403, {})) is None
    assert "accept" in stripe((401, {}), (401, {})) and "activation" in stripe((200, {"charges_enabled": False}), (200, {"data": [hook]}))
    assert "no live webhook" in stripe(ready, (200, {"data": [{**hook, "url": "https://b.test"}]}))
    assert "misses" in stripe(ready, (200, {"data": [{**hook, "enabled_events": ["invoice.paid"]}]}))
