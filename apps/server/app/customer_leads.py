"""One customer, one open lead for each business, however they come: a phone call, the website chat, a website form or
WhatsApp.

The same customer: the same email, or the same phone number (only the last 10 digits count, so +1 or not does
not matter). Two people can share a phone, so a number that comes with another name joins nothing: the new lead gets a
note, and a person decides. The customer is never told that we know them: a number or an email typed in a chat does not prove
who they are.
"""

import re

from .agents.pack import same_person

MAX_NOTE = 2000
GIVEN_REF = "Reference given this time: "  # the note of a customer who sent one more form
UNKNOWN = "Caller"  # the name of a lead whose caller left no details


def digits(phone):
    d = re.sub(r"\D", "", str(phone or ""))[-10:]
    return d if len(d) >= 7 else None


def _digits_sql(column):
    return rf"right(regexp_replace({column}, '\D', '', 'g'), 10)"


async def add_note(tx, lead_id, body):
    await tx.query("insert into notes (lead_id, body) values ($1, $2)", [lead_id, body[:MAX_NOTE]])


async def lock_customer(tx, business_id, who):
    """Two requests from one customer at the same moment take turns, so they cannot both start a lead."""
    await tx.query("select pg_advisory_xact_lock(hashtext($1))", [f"{business_id}:{who}"])


async def same_customer(tx, business_id, phones=(), email=None, lead_ids=(), leave_out=None, name=None):
    """The newest lead of the same customer, open ones first; None for a new customer. lead_ids: leads known to
    be theirs. A lead with this phone number but another name comes back with open False and other_name True."""
    rows = await tx.query(
        f"""select l.id, l.ref, l.contact_name, l.contact_phone, l.contact_email, l.request, l.next_action,
                   l.status not in ('booked', 'closed') as open,
                   (l.id = any($2::uuid[]) or lower(l.contact_email) = lower($4)) is true as certain
              from leads l
             where l.business_id = $1 and l.request not like '%Browser test call.%' and l.id is distinct from $5::uuid
               and (l.id = any($2::uuid[])
                 or {_digits_sql('l.contact_phone')} = any($3::text[])
                 or lower(l.contact_email) = lower($4)
                 or exists (select 1 from receptionist_calls c
                             where c.lead_id = l.id and not c.test and {_digits_sql('c.caller_phone')} = any($3::text[])))
             order by open desc, l.created_at desc limit 50""",
        [business_id, list(lead_ids), [d for p in phones if (d := digits(p))], email, leave_out],
    )
    given = None if name == UNKNOWN else name
    for r in rows:
        if r["certain"] or r["contact_name"] == UNKNOWN or same_person(given, r["contact_name"]):
            return r
    return {**rows[0], "open": False, "other_name": True} if rows else None


def earlier_lead_note(known):
    if known.get("other_name"):
        return (f"Please check: {known['ref']} has the same phone number but another name ({known['contact_name']}), so the two were not"
                " joined.")
    return f"This customer has an earlier lead: {known['ref']}."


async def join_lead(tx, known, contact, request, next_action, due, replaces, how):
    """Puts a new request on the customer's open lead. The lead keeps its owner, status and name.

    replaces: it becomes the lead's request (what it said before moves to a note); otherwise it is a note and the
    lead's request stands. how: "called again", "wrote again in the website chat".
    """
    name, phone, email = (contact.get(k) for k in ("name", "phone", "email"))
    if replaces:
        this = "call" if how.startswith("called") else "message"
        note = [f"The customer {how} and the request was updated. Before this {this} it was:\n{known['request']}"]
    else:
        note = [f"The customer {how}.\n{request}"]
    if name and UNKNOWN not in (name, known["contact_name"]) and name.lower() != known["contact_name"].lower():
        note.append(f"Name given this time: {name}")
    if phone and known["contact_phone"] and digits(phone) != digits(known["contact_phone"]):
        note.append(f"Number given this time: {phone}")
    if email and known["contact_email"] and email.lower() != known["contact_email"].lower():
        note.append(f"Email given this time: {email}")
    await add_note(tx, known["id"], "\n".join(note))
    await tx.query(
        f"""update leads set contact_name = case when contact_name = '{UNKNOWN}' then coalesce($2, contact_name) else contact_name end,
                contact_phone = coalesce(contact_phone, $3), contact_email = coalesce(contact_email, $4),
                request = case when $5 then $6 else request end, next_action = case when $5 then $7 else next_action end,
                due_date = least(due_date, $8::date), version = version + 1, updated_at = now()
          where id = $1""",
        [known["id"], name, phone, email, replaces, request, next_action, due],
    )
