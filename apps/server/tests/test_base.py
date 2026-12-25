import subprocess
from pathlib import Path

import pytest
from psycopg.conninfo import conninfo_to_dict

from app.auth.guard import Rate
from app.auth.sessions import SESSION_IDLE_MS, SESSION_MAX_MS
from app.clock import iso
from app.db import connection_url, migrate
from app.shared import format_cad

ROOT = Path(__file__).resolve().parents[3]
T0 = 1_800_000_000_000


async def user(db, email):
    return (await db.query("select * from users where email = $1", [email]))[0]


async def sign_in(client, db, email):
    token, csrf = await client.app.state.sessions.create((await user(db, email))["id"], "session")
    client.cookies.set("pulse_session", token, path="/api")
    return csrf


def test_shared_data_is_up_to_date():
    now = subprocess.run(["node", "scripts/export-shared.js", "--print"], cwd=ROOT, capture_output=True, check=True).stdout
    assert (ROOT / "apps/server/app/shared.json").read_bytes().replace(b"\r\n", b"\n") == now, "run npm run shared:export"


def test_prices_read_as_on_the_website():
    assert [format_cad(c) for c in (2500, 2550, 249500, 0)] == ["C$25", "C$25.50", "C$2,495", "C$0"]


def test_a_remote_database_is_always_checked_over_tls():
    assert "sslmode=verify-full&sslrootcert=ca.crt" in connection_url("postgres://u:p@db.example.com/x?sslmode=disable", "ca.crt")
    assert connection_url("postgres://u:p@127.0.0.1/x").endswith("sslmode=disable")
    for password in ("p@ss:w%40rd", "p%40ss%3Aw%40rd"):  # typed as it is, or already escaped
        parts = conninfo_to_dict(connection_url(f"postgres://u.x:{password}@db.example.com:5432/x"))
        assert (parts["user"], parts["password"], parts["host"], parts["port"]) == ("u.x", "p@ss:w@rd", "db.example.com", "5432")


async def test_health_unknown_routes_and_bad_methods(client_for):
    client = client_for()
    res = await client.get("/api/health")
    assert (res.status_code, res.json()) == (200, {"status": "ok"})
    for res in (await client.get("/api/nope"), await client.post("/api/health")):
        assert (res.status_code, res.json()["error"]["code"]) == (404, "not_found")


async def test_values_come_back_as_the_first_server_had_them(db):
    [row] = await db.query(
        "select $1::uuid as id, $2::jsonb as j, $3::text[] as a, $4::int + 1 as n, $5::timestamptz as t, null as z,"
        " count(*) as c from users",
        ["5161a195-d199-43fa-831a-f2159dadf944", {"a": [1, "é"]}, ['x"y', "a,b", None], 4, iso(T0)],
    )
    assert row["id"] == "5161a195-d199-43fa-831a-f2159dadf944"
    assert (row["j"], row["a"], row["n"], row["z"]) == ({"a": [1, "é"]}, ['x"y', "a,b", None], 5, None)
    assert iso(row["t"]) == iso(T0) and isinstance(row["c"], int)


async def test_reads_go_out_together_and_a_failed_transaction_saves_nothing(db):
    assert await db.together([("select $1::int as n", [i]) for i in range(3)]) == [[{"n": 0}], [{"n": 1}], [{"n": 2}]]
    before = await db.query("select count(*) as n from notes")
    with pytest.raises(ZeroDivisionError):
        async with db.transaction() as tx:
            await tx.query("delete from notes")
            raise ZeroDivisionError
    assert await db.query("select count(*) as n from notes") == before
    assert await migrate(db) == []  # a second run changes nothing


async def test_sign_in_is_needed_and_roles_get_their_own_view(client_for, db):
    client = client_for()
    assert (await client.get("/api/me")).status_code == 401
    await sign_in(client, db, "admin@pulse.test")
    me = (await client.get("/api/me")).json()
    assert (me["home"], me["tenant"], me["screens"], len(me["businesses"])) == ("/admin", None, [], 4)
    owner = client_for()
    await sign_in(owner, db, "both@harbour.test")
    me = (await owner.get("/api/me")).json()
    assert me["home"] == "/app" and "leads" in me["screens"]
    assert {b["name"].split()[0] for b in me["businesses"]} == {"Harbour"}  # never another account's


async def test_sessions_end_when_idle_too_old_or_suspended(client_for, db):
    clock = {"t": T0}
    client = client_for(now=lambda: clock["t"])
    await sign_in(client, db, "admin@pulse.test")
    clock["t"] += SESSION_IDLE_MS - 1
    assert (await client.get("/api/me")).status_code == 200
    clock["t"] += SESSION_IDLE_MS
    res = await client.get("/api/me")
    assert res.status_code == 401 and "pulse_session=" in res.headers["set-cookie"]  # the dead cookie is cleared

    await sign_in(client, db, "admin@pulse.test")
    for _ in range(SESSION_MAX_MS // (SESSION_IDLE_MS - 1)):
        clock["t"] += SESSION_IDLE_MS - 1
        await client.get("/api/me")
    clock["t"] += SESSION_IDLE_MS - 1
    assert (await client.get("/api/me")).status_code == 401

    await sign_in(client, db, "both@harbour.test")
    await db.query("update users set status = 'suspended' where email = 'both@harbour.test'")
    res = await client.get("/api/me")
    assert (res.status_code, res.json()["error"]["code"]) == (403, "account_suspended")
    await db.query("update users set status = 'active' where email = 'both@harbour.test'")


async def test_writes_need_our_origin_the_csrf_token_and_the_right_role(client_for, db):
    from typing import Annotated

    from app.auth.guard import Caller, guard

    client = client_for(trust_proxy=1)

    @client.app.post("/api/x")
    async def write(caller: Annotated[Caller, guard("admin", max_bytes=100)]):
        return {"ok": True}

    @client.app.post("/api/open")
    async def public(caller: Annotated[Caller, guard("visitor", rate=Rate(2, 60))]):
        return {"ok": True}

    csrf = await sign_in(client, db, "admin@pulse.test")
    assert (await client.post("/api/x")).json()["error"]["code"] == "csrf_failed"
    good = {"x-csrf-token": csrf}
    assert (await client.post("/api/x", headers=good)).status_code == 200
    assert (await client.post("/api/x", headers={**good, "origin": "http://test"})).status_code == 200
    assert (await client.post("/api/x", headers={**good, "origin": "https://evil.test"})).status_code == 403
    assert (await client.post("/api/x", headers={**good, "sec-fetch-site": "cross-site"})).status_code == 403
    assert (await client.post("/api/x", headers=good, content=b"x" * 101)).status_code == 413
    client.cookies.clear()
    csrf = await sign_in(client, db, "sales@pulse.test")
    assert (await client.post("/api/x", headers={"x-csrf-token": csrf})).status_code == 403

    # Each address has its own count; one the visitor makes up does not give a new one.
    codes = [(await client.post("/api/open", headers={"x-forwarded-for": f"1.1.1.{i}, 9.9.9.9"})).status_code for i in range(3)]
    assert codes == [200, 200, 429]
    assert (await client.post("/api/open", headers={"x-forwarded-for": "8.8.8.8"})).status_code == 200


@pytest.mark.parametrize("included", [False, True])
def test_a_route_without_a_guard_stops_the_server(included):
    from fastapi import APIRouter, FastAPI

    from app.auth.guard import check_routes

    app, router = FastAPI(), APIRouter()
    (router if included else app).get("/api/forgotten")(lambda: {})
    app.include_router(router)
    with pytest.raises(RuntimeError, match="/api/forgotten"):
        check_routes(app)
