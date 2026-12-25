"""Sales facts of our own leads (docs/marketing-system-plan.md, step 1): brand, source, permission to contact and
stage. Kept beside the lead in lead_sales; clients' leads never have any."""

import re

FIELDS = ("source", "medium", "campaign", "referrer")
# Channels only Deskavo itself runs today. A lead typed in by staff may be for either brand: not recorded.
DESKAVO_CHANNELS = ("phone", "web_form", "chat", "whatsapp")


def clean_origin(origin):
    """Where a visitor came from, as their browser says. It can be anything, so what does not look right is left out
    and never stops the enquiry. Nothing with an @: some links carry the reader's email address."""
    out = {}
    for k in FIELDS:
        v = origin.get(k) if isinstance(origin, dict) else None
        v = "".join(c for c in re.sub(r"\s+", " ", v) if c.isprintable()).strip() if isinstance(v, str) else ""
        out[k] = v if v and len(v) <= 100 and "@" not in v else None
    return out


async def record_enquiry(tx, lead_id, brand, origin, consent_from):
    """Beside a new lead of our own, in the same transaction. The person has just agreed to be contacted."""
    o = clean_origin(origin)
    await tx.query(
        """insert into lead_sales (lead_id, brand, utm_source, utm_medium, utm_campaign, referrer_host, consent_at, consent_from)
           values ($1, $2, $3, $4, $5, $6, now(), $7) on conflict (lead_id) do nothing""",
        [lead_id, brand, *(o[k] for k in FIELDS), consent_from])


async def find_sales(q, lead):
    """The facts of one of our own leads. Without a row: stage New, version 0, nothing recorded."""
    rows = await q.query("select * from lead_sales where lead_id = $1", [lead["id"]])
    if rows:
        return rows[0]
    return {"brand": "deskavo" if lead["channel"] in DESKAVO_CHANNELS else None, "stage": "new", "stage_at": lead["created_at"],
            "utm_source": None, "utm_medium": None, "utm_campaign": None, "referrer_host": None, "consent_at": None,
            "consent_from": None, "is_test": False, "version": 0}


def sales_view(r):
    return {
        "brand": r["brand"], "stage": r["stage"], "stageAt": r["stage_at"],
        "origin": {"source": r["utm_source"], "medium": r["utm_medium"], "campaign": r["utm_campaign"], "referrer": r["referrer_host"]},
        "consentAt": r["consent_at"], "consentFrom": r["consent_from"], "isTest": r["is_test"], "version": r["version"],
    }
