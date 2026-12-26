"""Leads (docs/api.md): every signed-in role, only for businesses whose plan opens the Leads screen for them. A lead
of another business gets the same answer as one that does not exist."""

import re
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel, Field, field_validator

from ..activity import activity_view, log_activity
from ..auth.guard import Caller, guard
from ..clock import iso
from ..customer_leads import GIVEN_REF
from ..errors import ApiError
from ..forms import Contact, ContactEmail, ContactName, Day, Id, Phone, Status, choice, due_date_problem, optional, problem, text
from ..forms import Request as RequestText
from ..leads import FROM, OVERDUE, SELECT, lead_view
from ..notifications import enqueue_notifications
from ..sales import find_sales, sales_view
from ..shared import DATA
from ..spreadsheet import csv_file
from ..when import today_in

router = APIRouter()
SignedIn = Annotated[Caller, guard(*DATA["USER_ROLES"], screen="leads")]
ORDER = f"order by {OVERDUE} desc, l.due_date asc nulls last, l.created_at desc, l.ref desc"
NextAction = text(0, 200, long="Keep the next action under 200 characters.")
Search = text(0, 100)


class LeadQuery(BaseModel):
    tab: Literal["all", "open", "overdue", "done", "mine"] = "all"
    status: optional(Status) = None
    owner: optional(Literal["me", "none"] | Id) = None
    channel: optional(choice(DATA["LEAD_CHANNELS"], "Choose a channel.")) = None
    overdue: optional(bool) = None
    businessId: optional(Id) = None
    q: optional(Search) = None
    page: Annotated[int, Field(ge=1, le=1_000_000)] = 1
    pageSize: Annotated[int, Field(ge=1, le=DATA["MAX_PAGE_SIZE"])] = DATA["PAGE_SIZE"]


class NewLead(Contact):
    businessId: Id
    source: choice(DATA["MANUAL_LEAD_SOURCES"], "Choose where it came from.") = "manual"
    request: RequestText
    ownerId: Id | None = None
    status: Status = "new"
    nextAction: optional(NextAction) = None
    dueDate: optional(Day) = Field(default=None, validate_default=True)

    @field_validator("dueDate")
    @classmethod
    def _due(cls, v, info):
        if "status" in info.data and (message := due_date_problem(info.data["status"], v)):
            raise problem(message)
        return v


class ContactChange(BaseModel):
    name: ContactName | None = None
    email: ContactEmail = None
    phone: Phone = None


class LeadChange(BaseModel):
    version: Annotated[int, Field(ge=1)]  # the version the editor loaded
    ownerId: Id | None = None
    status: Status | None = None
    nextAction: NextAction | None = None
    dueDate: Day | None = None
    contact: ContactChange | None = None
    request: RequestText | None = None


class SalesChange(BaseModel):
    version: Annotated[int, Field(ge=0)]  # 0: nothing was recorded yet
    brand: choice(DATA["SALES_BRANDS"], "Choose a brand.") | None = None
    stage: choice(DATA["SALES_STAGES"], "Choose a stage.") | None = None
    evidence: optional(text(0, 500, long="Keep it under 500 characters.")) = None
    isTest: bool | None = None


class NewNote(BaseModel):
    body: text(1, 2000, "Write a note first.", "Keep notes under 2,000 characters.")


def _invalid(field, message):
    return ApiError(422, fieldErrors={field: [message]})


class Where:
    """Collects SQL conditions, with ? for each value."""

    def __init__(self):
        self.conditions, self.params = [], []

    def add(self, sql, *values):
        for v in values:
            self.params.append(v)
            sql = sql.replace("?", f"${len(self.params)}", 1)
        self.conditions.append(sql)

    @property
    def sql(self):
        return "where " + " and ".join(self.conditions) if self.conditions else ""


def _scope(caller, business_id=None):
    where = Where()
    if caller.business_ids is not None:
        where.add("l.business_id = any(?::uuid[])", caller.business_ids)
    if business_id:
        if not caller.in_scope(business_id):
            raise ApiError(404)
        where.add("l.business_id = ?", business_id)
    return where


def _filters(caller, query: LeadQuery):
    where = _scope(caller, query.businessId)
    match query.tab:
        case "open":
            where.add("l.status not in ('booked', 'closed')")
        case "done":
            where.add("l.status in ('booked', 'closed')")
        case "overdue":
            where.add(OVERDUE)
        case "mine":
            where.add("l.owner_id = ?", caller.user["id"])
    if query.status:
        where.add("l.status = ?", query.status)
    if query.channel:
        where.add("l.channel = ?", query.channel)
    if query.overdue is not None:
        where.add(OVERDUE if query.overdue else f"not {OVERDUE}")
    if query.owner == "none":
        where.add("l.owner_id is null")
    elif query.owner:
        where.add("l.owner_id = ?", caller.user["id"] if query.owner == "me" else query.owner)
    if query.q:
        like = "%" + re.sub(r"([\\%_])", r"\\\1", query.q) + "%"
        columns = ("l.ref", "l.contact_name", "l.contact_email", "l.contact_phone", "l.request")
        # A customer who came back may quote the newer reference that inquiries.py kept in a note.
        given = "exists (select 1 from notes n where n.lead_id = l.id and n.body = ?)"
        where.add("(" + " or ".join([*(f"{c} ilike ?" for c in columns), given]) + ")", *[like] * len(columns),
                  GIVEN_REF + query.q.strip().upper())
    return where


async def _find(q, caller, lead_id, lock=False):
    rows = await q.query(f"{SELECT} where l.id = $1 {'for update of l' if lock else ''}", [str(lead_id)])
    if not rows or not caller.in_scope(rows[0]["business_id"]):
        raise ApiError(404)
    return rows[0]


async def _check_owner(q, user_id, business_id):
    if not await q.query(
            """select 1 from memberships m join users u on u.id = m.user_id
                where m.user_id = $1 and m.business_id = $2 and u.status = 'active'""", [user_id, business_id]):
        raise _invalid("ownerId", "Choose someone from this business.")


async def _log(q, caller, lead, action, **details):
    await log_activity(q, action, lead["business_id"], actor_id=caller.user["id"], entity_type="lead", entity_id=lead["id"], **details)


async def _assigned(q, caller, lead):
    """Writes down the lead's owner and tells them, unless they took it themselves."""
    owner = lead["owner_id"]
    await _log(q, caller, lead, "lead.assigned", ownerId=owner, ownerName=lead["owner_name"])
    if owner and owner != caller.user["id"]:
        await enqueue_notifications(q, [owner], "lead.assigned", lead["id"], lead["business_id"])


@router.get("/api/leads")
async def leads(request: Request, caller: SignedIn, query: Annotated[LeadQuery, Query()]):
    where = _filters(caller, query)
    scope = _scope(caller, query.businessId)  # the counts cover every lead the person can see, whatever the filters
    [total], items, [counts] = await request.app.state.db.together([
        (f"select count(*)::int as n {FROM} {where.sql}", where.params),
        (f"{SELECT} {where.sql} {ORDER} limit {query.pageSize} offset {(query.page - 1) * query.pageSize}", where.params),
        (f"""select count(*) filter (where l.status = 'new')::int as new,
                    count(*) filter (where l.status = 'follow_up_due')::int as "followUpDue",
                    count(*) filter (where {OVERDUE})::int as overdue,
                    count(*) filter (where l.status = 'booked')::int as booked,
                    count(*) filter (where l.status = 'in_progress')::int as "inProgress",
                    count(*) filter (where l.status not in ('booked', 'closed'))::int as open,
                    count(*) filter (where l.status in ('booked', 'closed'))::int as done {FROM} {scope.sql}""", scope.params),
    ])
    return {"items": [lead_view(r) for r in items], "total": total["n"], "page": query.page, "pageSize": query.pageSize, "counts": counts}


@router.get("/api/leads/export")
async def export(request: Request, caller: SignedIn, query: Annotated[LeadQuery, Query()]):
    where = _filters(caller, query)
    rows = await request.app.state.db.query(f"{SELECT} {where.sql} {ORDER}", where.params)
    today = today_in("America/Toronto", request.app.state.settings.now())
    return csv_file(f"leads-{today}.csv", [lead_view(r) for r in rows], [
        ("Reference", lambda x: x["ref"]),
        ("Business", lambda x: x["businessName"]),
        ("Channel", lambda x: DATA["LEAD_CHANNEL_LABELS"][x["channel"]]),
        ("Created", lambda x: iso(x["createdAt"])),
        ("Contact name", lambda x: x["contact"]["name"]),
        ("Email", lambda x: x["contact"]["email"]),
        ("Phone", lambda x: x["contact"]["phone"]),
        ("Request", lambda x: x["request"]),
        ("Owner", lambda x: x["ownerName"]),
        ("Status", lambda x: DATA["LEAD_STATUS_LABELS"][x["status"]]),
        ("Next action", lambda x: x["nextAction"]),
        ("Due date", lambda x: x["dueDate"]),
        ("Overdue", lambda x: "Yes" if x["overdue"] else "No"),
    ])


@router.get("/api/leads/{lead_id}")
async def lead(request: Request, lead_id: Id, caller: SignedIn):
    return lead_view(await _find(request.app.state.db, caller, lead_id))


@router.post("/api/leads", status_code=201)
async def add(request: Request, body: NewLead, caller: SignedIn):
    if not caller.in_scope(body.businessId):
        raise ApiError(404)
    async with request.app.state.db.transaction() as tx:
        if body.ownerId:
            await _check_owner(tx, body.ownerId, body.businessId)
        [new] = await tx.query(
            """insert into leads (business_id, channel, contact_name, contact_email, contact_phone, request, owner_id, status,
                                  next_action, due_date)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id""",
            [body.businessId, body.source, body.name, body.email, body.phone, body.request, body.ownerId, body.status, body.nextAction,
             body.dueDate])
        lead = await _find(tx, caller, new["id"])
        await _log(tx, caller, lead, "lead.created", channel=body.source)
        if lead["owner_id"]:
            await _assigned(tx, caller, lead)
    request.app.state.notifier.kick()
    return lead_view(lead)


@router.patch("/api/leads/{lead_id}")
async def change(request: Request, lead_id: Id, body: LeadChange, caller: SignedIn):
    given = body.model_fields_set - {"version"}
    if not given:
        raise _invalid("_form", "Change at least one field.")
    async with request.app.state.db.transaction() as tx:
        lead = await _find(tx, caller, lead_id, lock=True)
        if lead["version"] != body.version:
            raise ApiError(409, current=lead_view(lead))
        contact = body.contact.model_fields_set if body.contact else ()
        new = {
            "owner_id": body.ownerId if "ownerId" in given else lead["owner_id"],
            "status": body.status or lead["status"],
            "next_action": body.nextAction or None if "nextAction" in given else lead["next_action"],
            "due_date": body.dueDate if "dueDate" in given else lead["due_date"],
            "request": body.request or lead["request"],
            "contact_name": (body.contact and body.contact.name) or lead["contact_name"],
            "contact_email": body.contact.email if "email" in contact else lead["contact_email"],
            "contact_phone": body.contact.phone if "phone" in contact else lead["contact_phone"],
        }
        # Checked on the whole lead as it will be, not only on what was sent.
        if not new["contact_email"] and not new["contact_phone"]:
            raise _invalid("contact.email", "Enter an email or phone number.")
        if message := due_date_problem(new["status"], new["due_date"]):
            raise _invalid("dueDate", message)
        if new["owner_id"] and new["owner_id"] != lead["owner_id"]:
            await _check_owner(tx, new["owner_id"], lead["business_id"])
        columns = ", ".join(f"{k} = ${i}" for i, k in enumerate(new, 2))
        await tx.query(f"update leads set {columns}, version = version + 1, updated_at = now() where id = $1", [lead["id"], *new.values()])
        updated = await _find(tx, caller, lead["id"])

        changed = {k for k in new if new[k] != lead[k]}
        if "owner_id" in changed:
            await _assigned(tx, caller, updated)
        if "status" in changed:
            await _log(tx, caller, lead, "lead.status_changed", **{"from": lead["status"], "to": new["status"]})
        # Corrections record which fields changed, never the values (no personal data in logs).
        names = {"contact_name": "name", "contact_email": "email", "contact_phone": "phone", "request": "request"}
        if corrected := [name for k, name in names.items() if k in changed]:
            await _log(tx, caller, lead, "lead.corrected", fields=corrected)
        for k, field in (("next_action", "nextAction"), ("due_date", "dueDate")):
            if k in changed:
                await _log(tx, caller, lead, "lead.updated", field=field, **{"from": lead[k], "to": new[k]})
    request.app.state.notifier.kick()
    return lead_view(updated)


def _note(r, author):
    return {"id": r["id"], "leadId": r["lead_id"], "author": {"id": r["author_id"], "name": author} if r["author_id"] else None,
            "body": r["body"], "createdAt": r["created_at"]}


@router.get("/api/leads/{lead_id}/notes")
async def notes(request: Request, lead_id: Id, caller: SignedIn):
    db = request.app.state.db
    lead = await _find(db, caller, lead_id)
    rows = await db.query(
        """select n.id, n.lead_id, n.author_id, u.name as author_name, n.body, n.created_at
             from notes n left join users u on u.id = n.author_id where n.lead_id = $1 order by n.created_at, n.id""", [lead["id"]])
    return [_note(r, r["author_name"]) for r in rows]


@router.post("/api/leads/{lead_id}/notes", status_code=201)
async def add_note(request: Request, lead_id: Id, body: NewNote, caller: SignedIn):
    db = request.app.state.db
    lead = await _find(db, caller, lead_id)
    [row] = await db.query(
        "insert into notes (lead_id, author_id, body) values ($1, $2, $3) returning id, lead_id, author_id, body, created_at",
        [lead["id"], caller.user["id"], body.body])
    return _note(row, caller.user["name"])


@router.get("/api/leads/{lead_id}/history")
async def history(request: Request, lead_id: Id, caller: SignedIn):
    db = request.app.state.db
    lead = await _find(db, caller, lead_id)
    rows = await db.query(
        """select a.id, a.action, a.level, a.actor_id, u.name as actor_name, a.tenant_id, a.business_id, a.entity_type, a.entity_id,
                  a.details, a.created_at
             from activity_log a left join users u on u.id = a.actor_id
            where a.entity_type = 'lead' and a.entity_id = $1 order by a.created_at, a.id""", [lead["id"]])
    return [activity_view(r) for r in rows]


@router.get("/api/leads/{lead_id}/sales")
async def sales(request: Request, lead_id: Id, caller: SignedIn):
    """Brand, source, permission and stage of one of our own leads; null for a client's lead."""
    db = request.app.state.db
    lead = await _find(db, caller, lead_id)
    return sales_view(await find_sales(db, lead)) if lead["business_id"] == request.app.state.settings.business_id else None


@router.patch("/api/leads/{lead_id}/sales")
async def change_sales(request: Request, lead_id: Id, body: SalesChange, caller: SignedIn):
    async with request.app.state.db.transaction() as tx:
        lead = await _find(tx, caller, lead_id, lock=True)  # the lock also covers a lead that has no sales row yet
        if lead["business_id"] != request.app.state.settings.business_id:
            raise ApiError(404)
        old = await find_sales(tx, lead)
        if old["version"] != body.version:
            raise ApiError(409, current=sales_view(old))
        new = {"brand": body.brand or old["brand"], "stage": body.stage or old["stage"],
               "is_test": old["is_test"] if body.isTest is None else body.isTest}
        changed = {k for k in new if new[k] != old[k]}
        if not changed:
            raise _invalid("_form", "Change at least one field.")
        moved = "stage" in changed
        if moved and new["stage"] != "new" and not body.evidence:
            raise _invalid("evidence", f"Write this first: {DATA['SALES_STAGE_EVIDENCE'][new['stage']]}")
        await tx.query(
            """insert into lead_sales (lead_id, brand, stage, is_test) values ($1, $2, $3, $4)
               on conflict (lead_id) do update set brand = $2, stage = $3, is_test = $4, version = lead_sales.version + 1,
                   stage_at = case when lead_sales.stage = $3 then lead_sales.stage_at else now() end, updated_at = now()""",
            [lead["id"], new["brand"], new["stage"], new["is_test"]])
        if moved:
            # What proves the stage is a note: people read it there, and the log holds no personal data.
            if body.evidence:
                await tx.query("insert into notes (lead_id, author_id, body) values ($1, $2, $3)",
                               [lead["id"], caller.user["id"], f"{DATA['SALES_STAGE_LABELS'][new['stage']]}: {body.evidence}"])
            await _log(tx, caller, lead, "lead.stage_changed", **{"from": old["stage"], "to": new["stage"]})
        if "brand" in changed:
            await _log(tx, caller, lead, "lead.brand_changed", **{"from": old["brand"], "to": new["brand"]})
        if "is_test" in changed:
            await _log(tx, caller, lead, "lead.test_marked", isTest=new["is_test"])
        return sales_view(await find_sales(tx, lead))


@router.get("/api/members")
async def members(request: Request, caller: SignedIn):
    """People who can own leads."""
    everyone = caller.business_ids is None
    return await request.app.state.db.query(
        f"""select u.id, u.name, array_agg(m.business_id order by m.business_id) as "businessIds"
              from users u join memberships m on m.user_id = u.id
             where u.status = 'active' {'' if everyone else 'and m.business_id = any($1::uuid[])'}
             group by u.id, u.name order by u.name""", [] if everyone else [caller.business_ids])
