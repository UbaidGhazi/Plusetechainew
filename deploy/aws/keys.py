"""Puts the Deepgram key, the OpenAI key and the live Stripe keys into the server's settings, by hand:

    sudo python3 /opt/deskavo/current/deploy/aws/keys.py

It asks for each value (nothing shows while pasting; Enter leaves it as it is), checks it with that company, and
restarts the API. If the API does not start with the new values, the old ones come back. It never prints a value.
"""

import getpass
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request

ENV = "/etc/deskavo/api.env"
OLD = f"{ENV}.before-keys"
EVENTS = {"checkout.session.completed", "invoice.paid", "invoice.payment_failed", "customer.subscription.updated",
          "customer.subscription.deleted"}


def ask(name, starts):
    while True:
        value = getpass.getpass(f"{name} (paste, then Enter; only Enter = no change): ").strip()
        if not value:
            return None
        if re.fullmatch(rf"(?:{starts})[A-Za-z0-9_-]{{16,}}", value):
            return value
        hint = f"it must start with {starts.replace('|', ' or ')}" if starts else "a key is one long word of letters and digits"
        print(f"  That is not it: {hint}. Try again.")


def get(url, key, scheme="Bearer"):
    """(status, answer)"""
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"Authorization": f"{scheme} {key}"}), timeout=20) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as err:
        return err.code, {}


def stripe_problem(key, address):
    """Why real payments would not work with this key, or None. A restricted key may not see everything: that is only said."""
    status, account = get("https://api.stripe.com/v1/account", key)
    if status == 401:
        return "Stripe does not accept this key."
    if status == 200 and not account.get("charges_enabled"):
        return "Stripe says this account cannot take payments yet. Finish the activation in the Stripe dashboard first."
    status, hooks = get("https://api.stripe.com/v1/webhook_endpoints?limit=100", key)
    if status != 200:
        print("  This key may not list webhooks, so check by hand that the live webhook exists.")
        return None
    ours = [h for h in hooks["data"] if h["url"] == address and h["status"] == "enabled"]
    if not ours:
        return f"There is no live webhook for {address} in Stripe. Make it first."
    if not any("*" in h["enabled_events"] or set(h["enabled_events"]) >= EVENTS for h in ours):
        return "The live webhook misses events. It needs: " + ", ".join(sorted(EVENTS))
    return None


def with_values(text, values):
    """The settings with these values: a line that is there is replaced, a missing one is added."""
    for name, value in values.items():
        line = f"{name}={value}"
        text, found = re.subn(rf"^{name}=.*$", lambda _, line=line: line, text, flags=re.M)
        if not found:
            text = text.rstrip("\n") + f"\n{line}\n"
    return text


def restart():
    subprocess.run(["systemctl", "restart", "deskavo-api"], check=False)
    for _ in range(40):
        time.sleep(1)
        try:
            with urllib.request.urlopen("http://127.0.0.1:3001/api/health", timeout=3):
                return True
        except OSError:
            pass
    return False


def main():
    if os.geteuid() != 0:
        sys.exit("Run this with sudo.")
    with open(ENV, encoding="utf-8") as f:
        text = f.read()
    values = {}
    if key := ask("Deepgram key", ""):
        if get("https://api.deepgram.com/v1/projects", key, "Token")[0] != 200:
            sys.exit("Deepgram does not accept this key. Nothing changed.")
        values["DEEPGRAM_API_KEY"] = key
    if key := ask("OpenAI key", "sk-"):
        if get("https://api.openai.com/v1/models", key)[0] == 401:
            sys.exit("OpenAI does not accept this key. Nothing changed.")
        values |= {"OPENAI_API_KEY": key, "SITE_AGENT_AI": "openai"}
    if key := ask("Stripe LIVE secret key", "sk_live_|rk_live_"):
        with open("/etc/deskavo/domain", encoding="utf-8") as f:
            address = f"https://{f.read().strip()}/api/stripe/events"
        if problem := stripe_problem(key, address):
            sys.exit(f"{problem} Nothing changed.")
        secret = ask("Signing secret of the LIVE webhook", "whsec_")
        if not secret:
            sys.exit("The live key needs the live webhook's signing secret too. Nothing changed.")
        values |= {"STRIPE_SECRET_KEY": key, "STRIPE_WEBHOOK_SECRET": secret}
    if not values:
        sys.exit("Nothing changed.")

    shutil.copy2(ENV, OLD)  # keeps the mode; the owner is set below
    owner = os.stat(ENV)
    os.chown(OLD, owner.st_uid, owner.st_gid)
    with open(ENV, "w", encoding="utf-8") as f:
        f.write(with_values(text, values))
    if restart():
        os.remove(OLD)
        print(f"Done. Changed: {', '.join(values)}. Deskavo is back online.")
        return
    shutil.copy2(OLD, ENV)
    os.remove(OLD)
    sys.exit("The API did not start with these values, so the old ones are back. "
             + ("It is online again." if restart() else "It does NOT answer: see journalctl -u deskavo-api."))


if __name__ == "__main__":
    main()
