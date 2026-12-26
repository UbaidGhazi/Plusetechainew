"""The scripted requests of test_same_as_before.py: every endpoint, every role, and the refusals."""

PULSE, HARBOUR_A, HARBOUR_B, MAPLE = (f"00000062-0000-4000-8000-00000000000{i}" for i in range(1, 5))
T_PULSE, T_HARBOUR, T_MAPLE = (f"00000074-0000-4000-8000-00000000000{i}" for i in range(1, 4))
ADMIN, SALES, HANA, OMAR, PRIYA, MIA, LEO = (f"00000075-0000-4000-8000-00000000000{i}" for i in range(1, 8))
NOBODY = "12345678-1234-4234-8234-123456789012"
SITE_KEY = "pk_demo_maple_7f3a2c91"
CODES = {"admin@pulse.test", "sales@pulse.test", "both@harbour.test"}
HOURS = {**{d: {"open": "08:30", "close": "16:00"} for d in ("mon", "tue", "wed", "thu", "fri")}, "sat": None, "sun": None}
FAQS = [{"question": "Do you have parking?", "answer": "Yes, behind the building."},
        {"question": "Do you open on holidays?", "answer": "No, we are closed."}]


def key(n):
    return f"aaaaaaaa-0000-4000-8000-{n:012}"


def http(who, method, url, body=None, save=None, **more):
    return {"as": who, "method": method, "url": url, **({} if body is None else {"body": body}), **({"save": save} if save else {}), **more}


def get(who, *urls):
    return [http(who, "GET", u) for u in urls]


def sign_in(who, email, password="demo", code=None):
    code = code or ("{{totp}}" if email in CODES else None)
    return [http(who, "POST", "/api/auth/login", {"email": email, "password": password}),
            *([http(who, "POST", "/api/auth/mfa", {"code": code})] if code else []), http(who, "GET", "/api/auth/csrf")]


def rows(sql, *params):
    return {"sql": sql, "params": list(params)}


# What the steps left behind.
LOG = rows("""select action, level, tenant_id, business_id, actor_id, entity_type, entity_id, details from activity_log
               where created_at > now() - interval '5 minutes' and created_at <= now() + interval '1 hour' order by created_at, action, details::text""")
LEFT = [
    LOG,
    rows("select name, status, plan_code, plan_version, setup_fee_cents, monthly_rate_cents, allowances, activation_date::text as day,"
         " billing_day, setup_fee_received, invoice_status, cancelled_at::text as ended, private_exception, internal from tenants order by name, id"),
    rows("select name, tenant_id, time_zone, hours, callback_inbox, fallback_destination from businesses order by name, tenant_id"),
    rows("select b.name, c.kind, c.state, c.monthly_limit, c.phone_number, c.site_key from channels c join businesses b on b.id = c.business_id"
         " order by b.name, c.kind"),
    rows("select b.name, s.plan_code, s.plan_version, s.activation_date::text as day, s.billing_day, s.closed_screens from subscriptions s"
         " join businesses b on b.id = s.business_id order by b.name"),
    rows("select email, name, role, status, tenant_id, mfa_enabled, notify_email, password_hash is null as no_password from users order by email"),
    rows("select u.email, b.name from memberships m join users u on u.id = m.user_id join businesses b on b.id = m.business_id order by 1, 2"),
    rows("select kind, status, details, tenant_id, business_id, requested_by, decided_by, decision_note from change_requests order by created_at, kind"),
    rows("select ref, contact_name, contact_email, contact_phone, business_name, plan_code, time_zone, note, status, tenant_id, decided_by,"
         " decision_note from plan_requests order by ref"),
    rows("select b.name, f.version, f.approver_name, f.created_by, q.position, q.question, q.answer from faq_sets f"
         " join businesses b on b.id = f.business_id join faqs q on q.faq_set_id = f.id order by 1, 2, 5"),
    rows("select ref, business_id, channel, contact_name, contact_email, contact_phone, request, owner_id, status, next_action,"
         " due_date::text as due, version from leads order by ref"),
    rows("select l.ref, n.user_id, n.kind, n.status, n.attempts from notifications n join leads l on l.id = n.lead_id"
         " order by l.ref, n.kind, n.user_id"),
    rows("select l.ref, n.author_id, n.body from notes n join leads l on l.id = n.lead_id order by l.ref, n.body"),
]

SIGN_IN = [
    *get("visitor", "/api/me", "/api/leads", "/api/auth/csrf", "/api/nothing", "/api/health"),
    http("x", "POST", "/api/auth/login", {}),
    http("x", "POST", "/api/auth/login", {"email": "nope", "password": ""}),
    http("x", "POST", "/api/auth/login", raw="{bad"),
    http("x", "POST", "/api/auth/login", {"email": "admin@pulse.test", "password": "wrong"}),
    http("x", "POST", "/api/auth/login", {"email": "nobody@pulse.test", "password": "demo"}),
    http("x", "POST", "/api/auth/login", {"email": "leo@maplegrove.test", "password": "demo"}),
    http("x", "POST", "/api/auth/mfa", {"code": "123456"}),
    http("x", "POST", "/api/auth/login", {"email": " Admin@Pulse.test ", "password": "demo"}),
    http("x", "POST", "/api/auth/mfa", {"code": "12"}),
    *[http("x", "POST", "/api/auth/mfa", {"code": "000000"}) for _ in range(6)],
    http("x", "POST", "/api/auth/mfa", {"code": "{{totp}}"}),
    *sign_in("admin", "admin@pulse.test"),
    *get("admin", "/api/me"),
    http("admin", "POST", "/api/leads", {}, headers={"x-csrf-token": "wrong"}),
    http("admin", "POST", "/api/auth/logout", headers={"origin": "https://evil.test"}),
    *sign_in("hana", "a@harbour.test"),
    *get("hana", "/api/me", "/api/profile", "/api/tenant", "/api/usage", "/api/app/overview", "/api/app/calls", "/api/app/billing",
         "/api/app/team", "/api/app/businesses", "/api/admin/overview", "/api/app/settings", "/api/app/chat-widget"),
    *sign_in("mia", "staff@maplegrove.test"),
    *get("mia", "/api/me", "/api/profile", "/api/tenant", "/api/app/overview", "/api/app/calls", "/api/app/chat-widget", "/api/app/businesses",
         "/api/usage", "/api/usage?format=csv", "/api/usage?cycle=previous", "/api/usage?cycle=2026-10-20", "/api/usage?cycle=bad"),
    *sign_in("sam", "sales@pulse.test"),
    *get("sam", "/api/me", "/api/profile", "/api/tenant", "/api/leads", "/api/usage", "/api/app/overview", "/api/members"),
    http("hana", "PATCH", "/api/profile", {"name": "  Hana L.  ", "notifyEmail": False}),
    http("hana", "PATCH", "/api/profile", {}),
    http("hana", "PATCH", "/api/profile", {"name": ""}),
    http("hana", "PATCH", "/api/app/settings", {"notifyEmail": True}),
    http("hana", "PATCH", "/api/app/settings", {"notifyEmail": "maybe"}),
    # A forgotten password
    http("y", "POST", "/api/auth/reset", {"email": "nobody@pulse.test"}),
    http("y", "POST", "/api/auth/reset", {"email": "bad"}),
    http("y", "POST", "/api/auth/reset", {"email": "a@harbour.test"}),
    {"mail": True, "save": "reset"},
    *get("y", "/api/auth/password?token=nope", "/api/auth/password?token={{reset.token}}"),
    http("y", "POST", "/api/auth/password", {"token": "{{reset.token}}", "password": "short"}),
    http("y", "POST", "/api/auth/password", {"token": "nope", "password": "long enough one"}),
    http("y", "POST", "/api/auth/password", {"token": "{{reset.token}}", "password": "correct horse battery"}),
    http("y", "POST", "/api/auth/password", {"token": "{{reset.token}}", "password": "correct horse battery"}),
    http("y", "POST", "/api/auth/login", {"email": "a@harbour.test", "password": "demo"}),
    *sign_in("y", "a@harbour.test", "correct horse battery"),
    # A new admin sets up codes at the first sign-in; anyone else may choose to
    rows("update users set mfa_enabled = false where email = 'sales@pulse.test'"),
    http("z", "POST", "/api/auth/login", {"email": "sales@pulse.test", "password": "demo"}, save="setup"),
    http("z", "POST", "/api/auth/mfa", {"code": "{{totp}}"}), http("z", "POST", "/api/auth/mfa/setup", {}),
    http("z", "POST", "/api/auth/mfa/setup", {"code": "000000"}),
    http("z", "POST", "/api/auth/mfa/setup", {"code": "{{totp:setup.mfaSetup.secret}}"}),
    *get("z", "/api/auth/csrf", "/api/me"),
    http("mia", "POST", "/api/auth/mfa/enroll", {}, save="enroll"),
    http("mia", "POST", "/api/auth/mfa/enroll/confirm", {"code": "000000"}),
    http("mia", "POST", "/api/auth/mfa/enroll/confirm", {"code": "{{totp:enroll.secret}}"}),
    http("mia", "POST", "/api/auth/mfa/enroll", {}),
    *get("mia", "/api/app/settings"),
    http("mia", "POST", "/api/auth/logout"),
    *get("mia", "/api/me"),
    # A session nobody uses ends
    {"tick": 9 * 3600}, *get("sam", "/api/me"),
    # A suspended account
    rows("update tenants set status = 'suspended' where id = $1", T_HARBOUR),
    http("w", "POST", "/api/auth/login", {"email": "b@harbour.test", "password": "demo"}),
    LEFT[5],
]

LEAD = {"businessId": HARBOUR_A, "name": "Sam Example", "phone": "555 010 0123", "request": "A call back, please.", "dueDate": "2030-01-05"}
INQUIRY = {"name": "Dana Example", "email": "Dana@Example.test", "request": "Tell me more.", "consent": True, "idempotencyKey": key(1)}
LEADS = [
    *sign_in("omar", "both@harbour.test"), *sign_in("hana", "a@harbour.test"), *sign_in("admin", "admin@pulse.test"),
    *get("omar", "/api/leads", "/api/leads?tab=open&page=2&pageSize=5", "/api/leads?tab=overdue", "/api/leads?tab=done", "/api/leads?tab=mine",
         "/api/leads?status=new&channel=phone", "/api/leads?owner=none", "/api/leads?owner=me", f"/api/leads?owner={HANA}", "/api/leads?q=PL-0010",
         "/api/leads?q=%25", "/api/leads?q=a_b", f"/api/leads?businessId={HARBOUR_B}&status=", f"/api/leads?businessId={MAPLE}",
         "/api/leads?tab=bad", "/api/leads?page=0", "/api/leads?pageSize=1000", "/api/leads?overdue=true", "/api/leads/export",
         "/api/leads/export?tab=open", "/api/members", f"/api/members?businessId={HARBOUR_B}", f"/api/members?businessId={MAPLE}", "/api/leads/nope",
         f"/api/leads/{NOBODY}", "/api/leads/0000006c-0000-4000-8000-0000000003f5"),  # the last: Harbour or another account's
    *get("hana", "/api/leads?pageSize=100", "/api/members"), *get("admin", "/api/leads?tab=open", "/api/members", "/api/leads/export?channel=chat"),
    http("omar", "POST", "/api/leads", {}),
    http("omar", "POST", "/api/leads", {**LEAD, "phone": "", "email": ""}),
    http("omar", "POST", "/api/leads", {**LEAD, "phone": "12"}),
    http("omar", "POST", "/api/leads", {**LEAD, "dueDate": None}),
    http("omar", "POST", "/api/leads", {**LEAD, "businessId": MAPLE}),
    http("omar", "POST", "/api/leads", {**LEAD, "ownerId": MIA}),
    http("omar", "POST", "/api/leads", {**LEAD, "source": "nowhere", "status": "lost", "email": "bad@", "name": "x", "request": " "}),
    http("omar", "POST", "/api/leads", LEAD, save="lead"),
    http("omar", "POST", "/api/leads", {**LEAD, "ownerId": HANA, "status": "assigned", "nextAction": "Ring twice", "email": "S@Example.test"}),
    http("omar", "POST", "/api/leads", {**LEAD, "businessId": HARBOUR_B, "status": "closed", "dueDate": ""}),
    http("omar", "PATCH", "/api/leads/{{lead.id}}", {"version": 1}),
    http("omar", "PATCH", "/api/leads/{{lead.id}}", {"version": 9, "status": "assigned"}),
    http("omar", "PATCH", "/api/leads/{{lead.id}}", {"version": 1, "dueDate": None}),
    http("omar", "PATCH", "/api/leads/{{lead.id}}", {"version": 1, "ownerId": MIA}),
    http("omar", "PATCH", "/api/leads/{{lead.id}}", {"version": 1, "ownerId": HANA, "status": "assigned", "nextAction": " Call "}),
    http("omar", "PATCH", "/api/leads/{{lead.id}}", {"version": 2, "contact": {"name": "Sam B", "email": "sam@example.test", "phone": None}}),
    http("omar", "PATCH", "/api/leads/{{lead.id}}", {"version": 3, "contact": {"email": None}}),
    http("omar", "PATCH", "/api/leads/{{lead.id}}", {"version": 3, "status": "booked", "dueDate": None, "request": "Changed.", "ownerId": None}),
    http("omar", "PATCH", "/api/leads/{{lead.id}}", {"version": 4, "status": "new"}),
    http("omar", "PATCH", f"/api/leads/{NOBODY}", {"version": 1, "status": "new"}),
    http("omar", "POST", "/api/leads/{{lead.id}}/notes", {"body": " "}),
    http("omar", "POST", "/api/leads/{{lead.id}}/notes", {"body": " Left a message. "}),
    http("hana", "POST", "/api/leads/{{lead.id}}/notes", {"body": "Spoke to them."}),
    http("hana", "POST", f"/api/leads/{NOBODY}/notes", {"body": "x"}),
    *get("omar", "/api/leads/{{lead.id}}", "/api/leads/{{lead.id}}/notes", "/api/leads/{{lead.id}}/history", f"/api/leads/{NOBODY}/history"),
    # The website's forms
    http("v", "POST", "/api/inquiries", {}),
    http("v", "POST", "/api/inquiries", {**INQUIRY, "website": "http://spam"}),
    http("v", "POST", "/api/inquiries", {**INQUIRY, "email": "", "consent": False, "package": "nope"}),
    http("v", "POST", "/api/inquiries", INQUIRY), http("v", "POST", "/api/inquiries", INQUIRY),
    http("v", "POST", "/api/inquiries", {**INQUIRY, "idempotencyKey": key(2), "email": "dana2@example.test", "businessName": "Dana Ltd", "package": "ai_receptionist"}),
    http("v", "POST", "/api/inquiries", {**INQUIRY, "idempotencyKey": key(3), "email": "dana3@example.test", "complaintTopic": "Billing", "businessName": "Dana Ltd"}),
    http("v", "POST", "/api/inquiries", {**INQUIRY, "idempotencyKey": key(4), "siteKey": SITE_KEY}),
    http("v", "POST", "/api/inquiries", {**INQUIRY, "idempotencyKey": key(5), "siteKey": "pk_unknown_key"}),
    {"tick": 60}, {"deliver": True}, *LEFT,
]

ROUTING = {"callbackInbox": "New@Harbour.test", "fallbackDestination": "Front desk"}


def ask(kind, business, details):
    return http("omar", "POST", "/api/app/change-requests", {"kind": kind, **({"businessId": business} if business else {}), "details": details})


BUSINESS = [
    *sign_in("omar", "both@harbour.test"), *sign_in("admin", "admin@pulse.test"), *sign_in("mia", "staff@maplegrove.test"),
    *get("omar", "/api/app/overview", "/api/app/calls", "/api/app/calls?page=2", "/api/app/calls?page=-4", "/api/app/calls?page=x",
         f"/api/app/calls?businessId={HARBOUR_A}", f"/api/app/calls?businessId={MAPLE}", "/api/app/businesses",
         f"/api/app/businesses/{HARBOUR_B}", f"/api/app/businesses/{MAPLE}", "/api/app/businesses/nope", "/api/app/agents", "/api/app/billing",
         "/api/app/team", "/api/app/settings", "/api/app/chat-widget", "/api/app/setup"),
    http("omar", "PATCH", f"/api/app/businesses/{HARBOUR_A}", {}),
    http("omar", "PATCH", f"/api/app/businesses/{HARBOUR_A}", {"timeZone": "Mars/Base", "hours": {"mon": None}}),
    http("omar", "PATCH", f"/api/app/businesses/{MAPLE}", {"hours": HOURS}),
    http("omar", "PATCH", f"/api/app/businesses/{HARBOUR_A}", {"timeZone": "America/Vancouver", "hours": HOURS}),
    ask("routing", HARBOUR_A, {"callbackInbox": "x"}), ask("routing", MAPLE, ROUTING),
    ask("routing", HARBOUR_A, {**ROUTING, "note": "Soon please"}), ask("routing", HARBOUR_A, ROUTING),
    ask("faqs", HARBOUR_A, {"items": []}), ask("faqs", HARBOUR_A, {"items": FAQS}),
    ask("plan_change", HARBOUR_A, {"planCode": "ai_receptionist"}), ask("plan_change", HARBOUR_A, {"planCode": "nope"}),
    ask("plan_change", HARBOUR_A, {"planCode": "phone_web_lead_desk"}), ask("cancellation", HARBOUR_B, {"note": "Moving away"}),
    ask("new_business", None, {"name": "Harbour C", "timeZone": "America/Halifax", "planCode": "nope"}),
    ask("new_business", None, {"name": " Harbour C ", "timeZone": "America/Halifax", "planCode": "website_lead_desk"}),
    *get("omar", "/api/app/businesses", f"/api/app/businesses/{HARBOUR_A}", "/api/app/billing"),
    http("omar", "POST", "/api/app/team", {"name": "", "email": "x", "businessIds": []}),
    http("omar", "POST", "/api/app/team", {"name": "New Person", "email": "new@harbour.test", "businessIds": [MAPLE]}),
    http("omar", "POST", "/api/app/team", {"name": "New Person", "email": "a@harbour.test", "businessIds": [HARBOUR_A]}),
    http("omar", "POST", "/api/app/team", {"name": "New Person", "email": "New@Harbour.test", "businessIds": [HARBOUR_A]}, save="new"),
    {"mail": True, "save": "invited"},
    http("n", "POST", "/api/auth/password", {"token": "{{invited.token}}", "password": "correct horse battery"}),
    *sign_in("n", "new@harbour.test", "correct horse battery"), *get("n", "/api/me", "/api/app/team"),
    http("omar", "DELETE", "/api/app/team/{{new.id}}"), http("omar", "DELETE", "/api/app/team/{{new.id}}"),
    http("omar", "DELETE", f"/api/app/team/{MIA}"), http("omar", "DELETE", f"/api/app/team/{OMAR}"), *get("n", "/api/me"),
    # Deskavo decides
    *get("admin", "/api/admin/change-requests", "/api/admin/change-requests?status=all", "/api/admin/change-requests?status=bad"),
    *get("omar", "/api/admin/change-requests"),
    *[step for kind in ("routing", "faqs", "plan_change", "cancellation", "new_business") for step in (
        {**rows("select id from change_requests where kind = $1 and status = 'pending' order by created_at desc limit 1", kind), "save": "r"},
        http("admin", "POST", "/api/admin/change-requests/{{r.0.id}}/decision", {"decision": "approve", "note": "Done"}))],
    http("admin", "POST", "/api/admin/change-requests/{{r.0.id}}/decision", {"decision": "approve"}),
    http("admin", "POST", "/api/admin/change-requests/{{r.0.id}}/decision", {"decision": "maybe"}),
    http("admin", "POST", f"/api/admin/change-requests/{NOBODY}/decision", {"decision": "reject"}),
    ask("plan_change", HARBOUR_B, {"planCode": "website_lead_desk"}),
    rows("update subscriptions set plan_code = 'website_lead_desk' where business_id = $1", HARBOUR_B),
    {**rows("select id from change_requests where kind = 'plan_change' and status = 'pending'"), "save": "r"},
    http("admin", "POST", "/api/admin/change-requests/{{r.0.id}}/decision", {"decision": "approve"}),
    http("admin", "POST", "/api/admin/change-requests/{{r.0.id}}/decision", {"decision": "reject", "note": "No"}),
    *get("admin", "/api/admin/change-requests?status=decided"), *get("omar", "/api/app/overview", "/api/app/agents", "/api/app/businesses"), *LEFT,
]

SIGN_UP = {"planCode": "website_lead_desk", "name": "Nora New", "email": "Nora@New.test", "businessName": "New Shop", "timeZone": "America/Toronto",
           "note": "", "consent": True}
APPROVE = {"decision": "approve", "planCode": "ai_receptionist", "businessName": "New Shop", "timeZone": "America/Toronto", "ownerName": "Nora New",
           "ownerEmail": "nora@new.test", "billingDay": 12, "note": "Welcome"}
SET_UP = {"businessId": "{{setup.businesses.0.id}}", "timeZone": "America/Halifax", "hours": HOURS, **ROUTING, "faqs": FAQS}
NEW_ACCOUNT = [
    *sign_in("admin", "admin@pulse.test"),
    http("v", "POST", "/api/plan-requests", {}), http("v", "POST", "/api/plan-requests", {**SIGN_UP, "website": "x"}),
    http("v", "POST", "/api/plan-requests", {**SIGN_UP, "planCode": "nope", "timeZone": "Mars", "consent": False, "phone": "1", "idempotencyKey": key(1)}),
    http("v", "POST", "/api/plan-requests", {**SIGN_UP, "idempotencyKey": key(1)}),
    http("v", "POST", "/api/plan-requests", {**SIGN_UP, "idempotencyKey": key(1)}),
    http("v", "POST", "/api/plan-requests", {**SIGN_UP, "idempotencyKey": key(2)}),
    http("v", "POST", "/api/plan-requests", {**SIGN_UP, "email": "other@new.test", "phone": "555 010 0100", "note": "Hi", "idempotencyKey": key(3)}),
    http("admin", "GET", "/api/admin/plan-requests", save="asked"), *get("admin", "/api/admin/plan-requests?status=x"),
    http("admin", "POST", "/api/admin/plan-requests/{{asked.items.0.id}}/decision", {"decision": "approve"}),
    http("admin", "POST", "/api/admin/plan-requests/{{asked.items.0.id}}/decision", {**APPROVE, "ownerEmail": "admin@pulse.test"}),
    http("admin", "POST", "/api/admin/plan-requests/{{asked.items.0.id}}/decision", APPROVE, save="account"),
    http("admin", "POST", "/api/admin/plan-requests/{{asked.items.0.id}}/decision", APPROVE),
    http("admin", "POST", "/api/admin/plan-requests/{{asked.items.1.id}}/decision", {"decision": "reject", "note": "Not now"}),
    http("admin", "POST", f"/api/admin/plan-requests/{NOBODY}/decision", {"decision": "reject"}),
    *get("admin", "/api/admin/plan-requests?status=all", "/api/admin/plan-requests?status=decided"),
    {"mail": True, "save": "invited"},
    http("nora", "POST", "/api/auth/password", {"token": "{{invited.token}}", "password": "nora's own password"}),
    http("nora", "POST", "/api/auth/password", {"token": "{{invited.token}}", "password": "correct horse battery"}),
    *sign_in("nora", "nora@new.test", "correct horse battery"),
    *get("nora", "/api/me", "/api/leads", "/api/app/overview"), http("nora", "GET", "/api/app/setup", save="setup"),
    http("nora", "POST", "/api/app/activation", {}),
    http("nora", "POST", "/api/app/activation", {"businesses": [{**SET_UP, "businessId": MAPLE}]}),
    http("nora", "POST", "/api/app/activation", {"businesses": [{**SET_UP, "faqs": FAQS * 60}]}),
    http("admin", "POST", "/api/admin/tenants/{{account.tenantId}}/status", {"action": "activate"}),
    *get("admin", "/api/admin/tenants/{{account.tenantId}}/go-live", "/api/admin/tenants/{{account.tenantId}}/access"),
    http("nora", "POST", "/api/app/activation", {"businesses": [SET_UP]}, save="sent"),
    http("nora", "POST", "/api/app/activation", {"businesses": [SET_UP]}), *get("nora", "/api/app/setup"),
    *get("admin", "/api/admin/change-requests", "/api/admin/overview"),
    http("admin", "POST", "/api/admin/change-requests/{{sent.id}}/decision", {"decision": "approve"}),
    *get("nora", "/api/me", "/api/app/setup", "/api/app/overview", "/api/app/agents", "/api/app/billing"),
    *get("admin", "/api/admin/tenants/{{account.tenantId}}/go-live"), *LEFT,
]

NEW_TENANT = {"name": "Added Account", "planCode": "website_lead_desk", "setupFeeCents": 1000, "monthlyRateCents": 5000, "allowances": {"chatSessions": 50},
              "activationDate": "2026-12-01", "businesses": [{"name": "First", "timeZone": "America/Toronto"}, {"name": "Second", "timeZone": "Europe/Paris"}]}
ADMIN_PAGES = [
    *sign_in("admin", "admin@pulse.test"), *sign_in("omar", "both@harbour.test"), *sign_in("sam", "sales@pulse.test"),
    *get("omar", "/api/admin/tenants", "/api/admin/users", "/api/admin/plans", "/api/admin/activity", "/api/admin/agents", "/api/admin/whatsapp"),
    *get("sam", "/api/admin/overview"),
    *get("admin", "/api/me", "/api/profile", "/api/admin/overview", "/api/admin/tenants", "/api/admin/tenants?q=har", "/api/admin/tenants?q=%25",
         f"/api/admin/tenants/{T_HARBOUR}", f"/api/admin/tenants/{NOBODY}", "/api/admin/tenants/nope", f"/api/admin/tenants/{T_HARBOUR}/access",
         f"/api/admin/tenants/{T_PULSE}/access", f"/api/admin/tenants/{T_MAPLE}/go-live", f"/api/admin/tenants/{NOBODY}/go-live",
         "/api/admin/activity", "/api/admin/activity?page=2&level=info", f"/api/admin/activity?tenantId={T_MAPLE}&level=", "/api/admin/activity?page=0",
         "/api/admin/activity?level=bad", "/api/admin/agents", "/api/admin/whatsapp", "/api/admin/users", "/api/admin/users?q=har&role=owner",
         "/api/admin/users?role=bad", f"/api/admin/businesses/{MAPLE}/faqs", f"/api/admin/businesses/{PULSE}/faqs",
         f"/api/admin/businesses/{NOBODY}/faqs", "/api/usage", f"/api/usage?tenantId={T_HARBOUR}&format=csv&cycle=previous"),
    http("admin", "GET", "/api/admin/plans", save="plans"),
    # Accounts
    http("admin", "POST", "/api/admin/tenants", {}),
    http("admin", "POST", "/api/admin/tenants", {**NEW_TENANT, "planVersion": "1999-01"}),
    http("admin", "POST", "/api/admin/tenants", {**NEW_TENANT, "planVersion": "{{plans.items.0.versions.0.version}}", "billingDay": 30, "activationDate": "soon"}),
    http("admin", "POST", "/api/admin/tenants", {**NEW_TENANT, "planVersion": "{{plans.items.0.versions.0.version}}"}, save="t"),
    *[http("admin", "POST", "/api/admin/tenants/{{t.id}}/status", {"action": a, "reason": "Because"}) for a in ("nope", "activate", "suspend", "activate", "cancel")],
    http("admin", "POST", f"/api/admin/tenants/{T_MAPLE}/status", {"action": "suspend"}),
    http("admin", "POST", f"/api/admin/tenants/{T_MAPLE}/status", {"action": "activate"}),
    http("admin", "PATCH", f"/api/admin/tenants/{T_MAPLE}/billing", {}),
    http("admin", "PATCH", f"/api/admin/tenants/{T_MAPLE}/billing", {"invoiceStatus": "bad"}),
    http("admin", "PATCH", f"/api/admin/tenants/{T_MAPLE}/billing", {"invoiceStatus": "overdue", "setupFeeReceived": False}),
    http("admin", "PATCH", f"/api/admin/tenants/{T_PULSE}/billing", {"invoiceStatus": "paid"}),
    # Businesses and channels
    http("admin", "PATCH", f"/api/admin/businesses/{MAPLE}", {"name": " Maple ", "hours": HOURS}),
    http("admin", "PATCH", f"/api/admin/businesses/{MAPLE}", {"hours": {**HOURS, "mon": {"open": "25:00", "close": "x"}}}),
    http("admin", "PATCH", f"/api/admin/businesses/{NOBODY}", {"name": "x"}),
    http("admin", "PATCH", f"/api/admin/businesses/{MAPLE}/routing", ROUTING), http("admin", "PATCH", f"/api/admin/businesses/{MAPLE}/routing", {}),
    http("admin", "PUT", f"/api/admin/businesses/{MAPLE}/faqs", {"approverName": "Mia", "items": FAQS}),
    http("admin", "PUT", f"/api/admin/businesses/{MAPLE}/faqs", {"approverName": "", "items": [{"question": "", "answer": ""}]}),
    http("admin", "PUT", f"/api/admin/businesses/{NOBODY}/faqs", {"approverName": "Mia", "items": FAQS}),
    http("admin", "PATCH", "/api/admin/channels/00000063-0000-4000-8000-000000000002", {}),
    http("admin", "PATCH", "/api/admin/channels/00000063-0000-4000-8000-000000000002", {"state": "bad", "monthlyLimit": -1}),
    http("admin", "PATCH", "/api/admin/channels/00000063-0000-4000-8000-000000000002", {"state": "off"}),
    http("admin", "PATCH", "/api/admin/channels/00000063-0000-4000-8000-000000000002", {"monthlyLimit": None}),
    http("admin", "PATCH", f"/api/admin/channels/{NOBODY}", {"state": "off"}),
    http("admin", "POST", f"/api/admin/businesses/{MAPLE}/whatsapp", {"phoneNumber": "12"}),
    http("admin", "POST", f"/api/admin/businesses/{MAPLE}/whatsapp", {"phoneNumber": "+1 555 010 0100"}),
    http("admin", "POST", f"/api/admin/businesses/{MAPLE}/whatsapp", {"phoneNumber": "+1 (555) 010-0177"}),
    http("admin", "POST", f"/api/admin/businesses/{MAPLE}/whatsapp", {"phoneNumber": "+1 555 010 0178"}),
    http("admin", "POST", f"/api/admin/businesses/{HARBOUR_A}/whatsapp", {"phoneNumber": "15550100177", "monthlyLimit": None}),
    *get("admin", "/api/admin/whatsapp"),
    # Dashboard access and plans
    http("admin", "PATCH", f"/api/admin/businesses/{HARBOUR_A}/subscription", {}),
    http("admin", "PATCH", f"/api/admin/businesses/{HARBOUR_A}/subscription", {"closedScreens": ["leads"]}),
    http("admin", "PATCH", f"/api/admin/businesses/{HARBOUR_A}/subscription", {"closedScreens": ["calls", "usage"]}),
    *get("omar", "/api/me", "/api/app/calls"),
    http("admin", "PATCH", f"/api/admin/businesses/{HARBOUR_A}/subscription", {"planCode": "website_lead_desk"}),
    http("admin", "PATCH", f"/api/admin/businesses/{HARBOUR_A}/subscription", {"planCode": "nope"}),
    http("admin", "PATCH", f"/api/admin/businesses/{NOBODY}/subscription", {"planCode": "website_lead_desk"}),
    http("admin", "POST", "/api/admin/plans/nope/versions", {"monthlyCents": 1, "setupCents": 1, "limitsText": "x", "allowances": {}}),
    http("admin", "POST", "/api/admin/plans/ai_receptionist/versions", {"monthlyCents": -1, "allowances": {"a b": 1}}),
    http("admin", "POST", "/api/admin/plans/ai_receptionist/versions",
         {"monthlyCents": 8900, "setupCents": 100, "limitsText": "200 minutes", "allowances": {"voiceMinutes": 200, "faqs": 1}}),
    http("admin", "PATCH", f"/api/admin/businesses/{HARBOUR_A}/subscription", {"planCode": "ai_receptionist", "closedScreens": []}),
    ask("faqs", HARBOUR_A, {"items": FAQS}),
    # People
    http("admin", "POST", "/api/admin/users", {}),
    http("admin", "POST", "/api/admin/users", {"name": "O", "email": "o@x.test", "role": "business_staff"}),
    http("admin", "POST", "/api/admin/users", {"name": "O", "email": "o@x.test", "role": "owner"}),
    http("admin", "POST", "/api/admin/users", {"name": "O", "email": "o@x.test", "role": "owner", "tenantId": T_PULSE}),
    http("admin", "POST", "/api/admin/users", {"name": "O", "email": "o@x.test", "role": "owner", "tenantId": "{{t.id}}"}),
    http("admin", "POST", "/api/admin/users", {"name": "O", "email": "admin@pulse.test", "role": "admin"}),
    http("admin", "POST", "/api/admin/users", {"name": "Olive", "email": "o@x.test", "role": "owner", "tenantId": T_MAPLE}, save="u"), {"mail": True},
    http("admin", "POST", "/api/admin/users", {"name": "Lee", "email": "lee@x.test", "role": "lead_staff", "tenantId": ""}),
    http("admin", "POST", "/api/admin/users/{{u.id}}/invite"), {"mail": True}, http("admin", "POST", f"/api/admin/users/{LEO}/invite"),
    http("admin", "PATCH", "/api/admin/users/{{u.id}}", {}), http("admin", "PATCH", f"/api/admin/users/{ADMIN}", {"status": "suspended"}),
    http("admin", "PATCH", "/api/admin/users/{{u.id}}", {"role": "admin"}), http("admin", "PATCH", "/api/admin/users/{{u.id}}", {"role": "business_staff"}),
    http("admin", "PATCH", f"/api/admin/users/{SALES}", {"role": "admin"}), http("admin", "PATCH", f"/api/admin/users/{SALES}", {"role": "lead_staff"}),
    http("admin", "PATCH", f"/api/admin/users/{HANA}", {"status": "suspended"}), http("admin", "PATCH", f"/api/admin/users/{HANA}", {"status": "active"}),
    http("admin", "PATCH", f"/api/admin/users/{NOBODY}", {"status": "active"}), http("admin", "PATCH", "/api/admin/users/{{u.id}}", {"status": "gone"}),
    http("admin", "POST", f"/api/admin/users/{OMAR}/reset-mfa"), http("admin", "POST", f"/api/admin/users/{ADMIN}/reset-mfa"),
    http("admin", "POST", f"/api/admin/users/{NOBODY}/reset-mfa"), *get("omar", "/api/me"),
    # Deskavo's website agent
    *get("admin", "/api/admin/agent/knowledge", "/api/admin/agent/search?q=price", "/api/admin/agent/search?q=", "/api/admin/agent/insights"),
    http("admin", "POST", "/api/admin/agent/knowledge/drafts", {"extra": [{"question": "x", "answer": ""}]}),
    http("admin", "POST", "/api/admin/agent/knowledge/drafts", {"extra": [{"question": "The offer?", "answer": "Our founding offer is C$50."}]}),
    http("admin", "POST", "/api/admin/agent/knowledge/drafts", {"extra": [{"question": "Do you ship pens?", "answer": "No pens are shipped.", "url": "/faq"}]}, save="d"),
    http("admin", "POST", "/api/admin/agent/knowledge/99/publish"), http("admin", "POST", "/api/admin/agent/knowledge/0/publish"),
    http("admin", "POST", "/api/admin/agent/knowledge/{{d.version}}/publish"), http("admin", "POST", "/api/admin/agent/knowledge/{{d.version}}/publish"),
    *get("admin", "/api/admin/agent/knowledge", "/api/admin/agent/search?q=Do%20you%20ship%20pens%3F"),
    http("v", "POST", "/api/agent/messages", {"messageId": key(1), "text": "How much is the AI receptionist?"}, save="c"),
    http("v", "POST", "/api/agent/messages", {"chatId": "{{c.chatId}}", "messageId": key(2), "text": "Do you repair bicycles?"}),
    rows("""insert into agent_outbox (business_id, chat_id, kind, payload, status, attempts, last_error)
            select business_id, id, 'demo_request', '{}', 'review', 5, 'X' from agent_chats limit 1"""),
    http("admin", "GET", "/api/admin/agent/insights?days=7", save="i"), *get("admin", "/api/admin/agent/insights?days=9"),
    http("admin", "POST", "/api/admin/agent/requests/{{i.review.0.id}}/retry"), http("admin", "POST", "/api/admin/agent/requests/{{i.review.0.id}}/retry"),
    http("admin", "POST", "/api/admin/agent/requests/nope/retry"),
    *get("admin", "/api/admin/overview", "/api/admin/activity", "/api/admin/agents"), *LEFT,
]


def chat(session, message, **more):
    return http("v", "POST", "/api/chat", {"siteKey": SITE_KEY, "sessionId": key(session), "message": message, **more})


def frame(**headers):
    return http("v", "GET", f"/widget/frame?siteKey={SITE_KEY}", headers=headers)


def used(business, kind, total):
    """Sets what a business used this month."""
    return [rows("delete from usage_events where business_id = $1 and kind = $2", business, kind),
            rows("insert into usage_events (business_id, channel_kind, kind, quantity, occurred_at) values ($1, $2, $3, $4::numeric, now())",
                 business, "voice" if kind == "voice_minutes" else "web_chat", kind, total)]


USAGE = rows("select business_id, channel_kind, kind, quantity::text as quantity, session_id, provider_event_id from usage_events"
             " where occurred_at > now() - interval '5 minutes' order by business_id, kind, quantity, provider_event_id, session_id")
WIDGET = [
    *get("v", "/widget.js", "/widget/assets/nope.js", "/widget/assets/..%2Fframe.html", "/widget/assets/x.html", "/widget/frame", "/widget/frame?siteKey=pk_unknown_key"),
    frame(), frame(referer="https://maplegrove.test/a"), frame(referer="https://www.maplegrove.test/"), frame(referer="https://evil.test/"),
    frame(referer="https://notmaplegrove.test/"), frame(referer="nonsense"), frame(referer="http://localhost:8080/"),
    *get("v", "/api/widget/config", "/api/widget/config?siteKey=pk_unknown_key", f"/api/widget/config?siteKey={SITE_KEY}"),
    http("v", "POST", "/api/chat", {}), chat(1, ""), chat(1, "x" * 501), chat(1, "hi", siteKey="pk_unknown_key"),
    chat(1, "What are your hours?"), chat(1, "How much does it cost?"), chat(1, "Tell me a joke"), chat(1, "Where are you LOCATED?"),
    chat(1, "Hi"), chat(1, "Do you help sellers?"), {"broken": True}, chat(1, "What are your hours?"), {"broken": False},
    *[chat(1, "What are your hours?") for _ in range(8)],
    http("v", "POST", "/api/chat", {"siteKey": SITE_KEY, "sessionId": key(1), "message": "x"}, headers={"origin": "https://evil.test"}),
    *used(MAPLE, "chat_session", "158"), chat(2, "What are your hours?"), chat(3, "What are your hours?"),
    *used(MAPLE, "chat_session", "199"), chat(4, "What are your hours?"), chat(5, "What are your hours?"), chat(4, "What are your hours?"),
    rows("update channels set state = 'fallback' where site_key = $1", SITE_KEY), chat(4, "What are your hours?"),
    *get("v", f"/api/widget/config?siteKey={SITE_KEY}"),
    rows("update channels set state = 'on' where site_key = $1", SITE_KEY), rows("update tenants set status = 'suspended' where id = $1", T_MAPLE),
    *get("v", f"/api/widget/config?siteKey={SITE_KEY}"), chat(6, "What are your hours?"),
    rows("select id, replies from chat_sessions order by id"), USAGE, LOG,
]
NUMBER = "+1 555 010 0100"


class Line:
    """Events of one call, numbered like the phone company's."""

    calls = 0

    def __init__(self, to=NUMBER):
        Line.calls += 1
        self.id, self.n = f"call-{Line.calls}", 0
        self.steps = [self.event("call.started", to=to)]

    def event(self, kind, id=None, attempt=1, **more):
        self.n += not id
        return {"event": {"id": id or f"{self.id}:{self.n}", "type": kind, "callId": self.id, **more}, "attempt": attempt}

    def says(self, *words):
        self.steps += [self.event("call.input", input=w) for w in words]
        return self

    def then(self, *steps):
        self.steps += steps
        return self

    def ends(self, **more):
        self.steps.append(self.event("call.ended", **more))
        return self.steps


def phone_line():
    a, b, c, d, e, f, g, h, i, j, k, m = (Line() for _ in range(12))
    never = a.event("call.input", id="other:1", input="1")
    never["event"]["callId"] = "unknown"
    reused = a.event("call.input", id="call-1:1", input="1")
    reused["event"]["callId"] = b.id
    return [
        rows("insert into faq_sets (business_id, version, approver_name) values ($1, 2, 'B')", HARBOUR_B),
        rows("""insert into faqs (faq_set_id, position, question, answer)
                select id, 1, 'What are your hours?', 'B is open late.' from faq_sets where business_id = $1 and version = 2""", HARBOUR_B),
        *used(HARBOUR_A, "voice_minutes", "10"), *used(HARBOUR_B, "voice_minutes", "10"),
        # A callback for A, with a question first, repeated events and the phone company's own count
        *a.says("1", "What are your hours?").then(a.event("call.input", id="call-1:3", input="What are your hours?")).says(
            "Can I get a discount?", "", "Sam Example", "five five five", "five five five oh one oh nine nine nine nine").then({"tick": 95}).says(
            "Wants a visit.", "hello?").then(a.event("usage.reported", seconds=140), a.event("usage.reported", attempt=3, seconds=96)).ends(),
        never, reused, {**a.event("call.ended"), "secret": "wrong-secret-wrong-secret-wrong"},
        {"event": {"id": "x y", "type": "nope", "callId": ""}}, http("v", "POST", "/api/voice/events", {}), {"deliver": True},
        # The menu: by name, by word, unclear twice, both named
        *b.says("Harbour Business B please", "What are your hours?", "", "x").then({"tick": 20}).ends(),
        *c.says("option two").ends(attempt=2), *d.says("9", "").ends(), *e.says("one or two", "banana").ends(), *f.says("harbour").ends(),
        *Line("+1 555 010 0999").says("1").ends(), *Line("").ends(),
        # No number given twice; the answer service down; the phone company's failure before and after the choice
        *g.says("1", "message", "Kim", "123", "nope").ends(),
        *h.says("1").then({"broken": True}, {"tick": 5}).says("What are your hours?").then({"broken": False}).ends(),
        *i.then(i.event("session.failed")).says("1").ends(), *j.says("2").then({"tick": 61}, j.event("session.failed", reason="timeout")).ends(),
        # Held time used up; a call whose end never came
        *k.says("1").then({"tick": 601}).says("hello").ends(),
        *m.says("1").steps, {"tick": 900}, *Line().says("1").ends(),
        # 80%, the last minutes, the limit, and the other business still open
        *used(HARBOUR_A, "voice_minutes", "79"), *Line().says("1").then({"tick": 90}).ends(),
        *used(HARBOUR_A, "voice_minutes", "97"), *Line().says("1").steps, *Line().says("1").ends(),
        *used(HARBOUR_A, "voice_minutes", "100"), *Line().says("1").ends(), *Line().says("2").ends(),
        # Switched off, without a fallback, and a cancelled account
        rows("update channels set state = 'off' where kind = 'voice' and business_id = $1", HARBOUR_B), *Line().says("2").ends(),
        rows("update businesses set fallback_destination = null where id = $1", HARBOUR_B), *Line().says("2").ends(),
        rows("update tenants set status = 'cancelled' where id = $1", T_HARBOUR), *Line().says("1").ends(), {"deliver": True},
        rows("""select id, phone_number, tenant_id, business_id, state, outcome, capture, menu_attempts, number_attempts, reserved_seconds, ai_seconds,
                       provider_seconds, lead_id, ended_at is null as open from voice_calls order by id collate "C\""""),
        rows("select id, call_id, type, attempts, response from voice_events where id <> 'call-1:1' order by id collate \"C\""),
        rows("select business_id, quantity::text as quantity, provider_event_id from usage_events where provider_event_id like 'voice:%' order by provider_event_id collate \"C\""),
        rows("select action, level, business_id, entity_type, details from activity_log where action like 'voice%' or action like 'usage%'"
             " or (action = 'lead.created' and details ? 'callId') order by details::text, action"),
        LEFT[10], LEFT[11],
    ]


SCENARIOS = {"sign_in": SIGN_IN, "leads": LEADS, "business": BUSINESS, "new_account": NEW_ACCOUNT, "admin": ADMIN_PAGES, "widget": WIDGET,
             "phone_line": phone_line()}
