"""The phone companies: Telnyx (in use) and Twilio. Both work the same way: signed webhooks, TwiML answers (Telnyx calls
it TeXML), and a REST call that changes what a live call is doing. What differs with Telnyx:
  - webhooks are signed with Ed25519 (Telnyx's key pair), not with our auth token
  - the stream must be told to carry raw μ-law both ways (its defaults are the call's codec and MP3)
  - a live call is changed under the AccountSid that Telnyx sends with each webhook
"""

import base64
import hashlib
import hmac
import json
import re
from urllib.parse import quote, urlencode

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

MAX_AGE_MS = 5 * 60_000
BUSY = ("Thanks for calling Deskavo. We cannot take more calls from this number right now. Please try again later, or visit"
        " deskavo dot C A.")
SORRY = "Sorry, our assistant is having trouble right now. Please call again later, or visit deskavo dot C A."


def _xml(text):
    for char, code in (("&", "&amp;"), ("<", "&lt;"), (">", "&gt;"), ("'", "&apos;"), ('"', "&quot;")):
        text = text.replace(char, code)
    return text


def _response(inside):
    return f'<?xml version="1.0" encoding="UTF-8"?><Response>{inside}</Response>'


CONNECT = _response("")  # nothing more to play: the two sides are connected
HANG_UP = _response("<Hangup/>")


def say_and_hang_up(text):
    return _response(f"<Say>{_xml(text)}</Say><Hangup/>")


def dial(number, action_url, caller_id, briefing_url):
    """Ring the team for up to 20 seconds; the result is then posted to action_url. briefing_url is played to the staff
    member when they answer, before the caller is connected."""
    caller = f' callerId="{_xml(caller_id)}"' if caller_id else ""
    return _response(f'<Dial timeout="20" action="{_xml(action_url)}" method="POST"{caller}>'
                     f'<Number url="{_xml(briefing_url)}" method="POST">{_xml(number)}</Number></Dial>')


def briefing(reason, accept_url):
    """What the staff member hears first: why the caller wants a person. Only a 1 connects them, so a voicemail that picks
    up never counts as answered. Only <Gather> and <Hangup>: Telnyx allows no more here."""
    why = f" The caller wants: {_xml(reason)}." if reason else ""
    return _response(f'<Gather numDigits="1" timeout="6" action="{_xml(accept_url)}" method="POST">'
                     f"<Say>Deskavo A I call.{why} Press 1 to take the call.</Say></Gather><Hangup/>")


class PhoneError(Exception):
    def __init__(self, name, status):
        super().__init__(f"{name} {status}")
        self.code = status


class Phone:
    """number: ours, shown to the team when a call is transferred."""

    name = stream_options = None

    def __init__(self, http, number):
        self.http, self.number = http, number

    def _stream_url(self, url, token):
        return url

    def stream(self, url, token, dropped_url):
        """Connects the call to the voice bridge. When the stream ends unexpectedly the call goes on to what follows: back
        to the agent (dropped_url), or the apology."""
        after = f'<Redirect method="POST">{_xml(dropped_url)}</Redirect>' if dropped_url else f"<Say>{_xml(SORRY)}</Say>"
        return _response(f'<Connect><Stream url="{_xml(self._stream_url(url, token))}"{self.stream_options}>'
                         f'<Parameter name="token" value="{_xml(token)}"/></Stream></Connect>{after}')

    async def _post(self, url, fields, **more):
        res = await self.http.post(url, content=urlencode(fields), timeout=8,
                                   headers={"Content-Type": "application/x-www-form-urlencoded", **more.pop("headers", {})}, **more)
        if not res.is_success:
            raise PhoneError(self.name, res.status_code)


def twilio_signature(auth_token, url, params):
    """HMAC-SHA1 of the full URL Twilio called, followed by every POST parameter name and value, sorted by name."""
    data = url + "".join(k + params[k] for k in sorted(params))
    return base64.b64encode(hmac.new(auth_token.encode(), data.encode(), hashlib.sha1).digest()).decode()


class Twilio(Phone):
    name, stream_options = "twilio", ""

    def __init__(self, http, account_sid, auth_token, number=None):
        super().__init__(http, number)
        self.account_sid, self.auth_token = account_sid, auth_token

    def valid_request(self, url, headers, body, params, now):
        given = headers.get("x-twilio-signature", "")
        return hmac.compare_digest(twilio_signature(self.auth_token, url, params).encode(), given.encode())

    async def update_call(self, call_sid, account_sid, twiml):
        await self._post(f"https://api.twilio.com/2010-04-01/Accounts/{quote(self.account_sid, '')}/Calls/{quote(call_sid, '')}.json",
                         {"Twiml": twiml}, auth=(self.account_sid, self.auth_token))


def _decoded(text):
    """base64, with or without the "=" at its end: the Telnyx key is often copied without it."""
    text = (text or "").strip().rstrip("=")
    try:
        return base64.b64decode(text + "=" * (-len(text) % 4), validate=True)
    except ValueError:
        return b""


class Telnyx(Phone):
    """public_key: as the Telnyx portal shows it (base64 of 32 bytes)."""

    name = "telnyx"
    stream_options = ' codec="PCMU" bidirectionalMode="rtp" bidirectionalCodec="PCMU" enableReconnect="false"'

    def __init__(self, http, api_key, public_key, number=None):
        super().__init__(http, number)
        raw = _decoded(public_key)
        if len(raw) != 32:
            raise ValueError("TELNYX_PUBLIC_KEY is not a Telnyx public key (Keys & Credentials > Public Key).")
        self.api_key, self.key = api_key, Ed25519PublicKey.from_public_bytes(raw)

    def _stream_url(self, url, token):
        # The token goes here and as a <Parameter>: Telnyx does not document under which name parameters arrive.
        return f"{url}?token={quote(token, '')}"

    def valid_request(self, url, headers, body, params, now):
        """Telnyx signs "<timestamp>|<raw body>"; requests more than five minutes old are refused."""
        timestamp = headers.get("telnyx-timestamp", "")
        if not re.fullmatch(r"[0-9]{1,12}", timestamp) or abs(now - int(timestamp) * 1000) > MAX_AGE_MS:
            return False
        try:
            self.key.verify(_decoded(headers.get("telnyx-signature-ed25519")), f"{timestamp}|".encode() + body)
        except InvalidSignature:
            return False
        return True

    async def update_call(self, call_sid, account_sid, texml):
        await self._post(f"https://api.telnyx.com/v2/texml/Accounts/{quote(account_sid, '')}/Calls/{quote(call_sid, '')}",
                         {"Texml": texml}, headers={"Authorization": f"Bearer {self.api_key}"})


# A signed token for one call: c the call, f the caller's number, r why the agent is back, v its voice, t a test call,
# a the Telnyx account, w why the caller wants a person. The phone company carries it into the media stream, so only
# streams this server started get in.

def _mac(secret, body):
    return base64.urlsafe_b64encode(hmac.new(secret.encode(), body.encode(), hashlib.sha256).digest()).decode().rstrip("=")


def sign_call_token(secret, payload, now, ttl_ms=2 * 60_000):
    text = json.dumps({**payload, "e": now + ttl_ms}, ensure_ascii=False, separators=(",", ":"))
    body = base64.urlsafe_b64encode(text.encode()).decode().rstrip("=")
    return f"{body}.{_mac(secret, body)}"


def verify_call_token(secret, token, now):
    body, _, mac = (token or "").partition(".")
    if not body or not hmac.compare_digest(_mac(secret, body).encode(), mac.encode()):
        return None
    payload = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    return payload if payload["e"] > now else None
