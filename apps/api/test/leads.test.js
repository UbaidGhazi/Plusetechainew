import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createDb, migrate, seed, IDS, DEV_AUTH } from '@pulse/db'
import { activityEntrySchema, addDays, leadListResponseSchema, leadSchema, noteSchema, todayIn } from '@pulse/shared'
import { buildApp } from '../src/app.js'
import { totp } from '../src/auth/totp.js'
import { MAX_ATTEMPTS } from '../src/notifications.js'

// Section 6 "done when": acceptance tests 1 (lead, assignment, alert, due date, follow-up),
// 3 (a passed due date shows as overdue) and 7 (another business's lead is not found).

let db
let app
const B = IDS.businesses
const U = IDS.users
const today = todayIn('America/Toronto')

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  app = buildApp({ db, inquiryBusinessId: B.pulse, autoDeliver: false, authRateLimit: { max: 1000, timeWindow: '1 minute' }, inquiryRateLimit: { max: 1000, timeWindow: '1 minute' } })
  await app.ready()
}, 60_000)
afterAll(async () => {
  await app?.close()
  await db?.close()
})

const sessions = {}
/** Signs in once per email and returns { jar, csrf }. */
async function as(email) {
  if (sessions[email]) return sessions[email]
  let res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: DEV_AUTH.password } })
  if (res.json().mfaRequired) {
    const challenge = res.cookies.find((c) => c.name === 'pulse_mfa').value
    res = await app.inject({ method: 'POST', url: '/api/auth/mfa', payload: { code: totp(DEV_AUTH.totpSecret) }, headers: { cookie: `pulse_mfa=${challenge}` } })
  }
  const cookie = `pulse_session=${res.cookies.find((c) => c.name === 'pulse_session').value}`
  const csrf = (await app.inject({ method: 'GET', url: '/api/auth/csrf', headers: { cookie } })).json().token
  sessions[email] = { cookie, csrf }
  return sessions[email]
}

async function call(email, method, url, body) {
  const s = await as(email)
  return app.inject({ method, url, payload: body, headers: { cookie: s.cookie, ...(method === 'GET' ? {} : { 'x-csrf-token': s.csrf }) } })
}
const get = (email, url) => call(email, 'GET', url)
const HANA = 'a@harbour.test' // Harbour Business A only
const OMAR = 'both@harbour.test' // Harbour A and B
const ADMIN = 'admin@pulse.test'

const count = async (sql, params) => (await db.query(sql, params)).rows[0].n
const firstLead = async (businessId) => (await db.query('select id from leads where business_id = $1 order by ref limit 1', [businessId])).rows[0].id

async function manualLead(email, overrides = {}) {
  const res = await call(email, 'POST', '/api/leads', {
    businessId: B.harbourA,
    name: 'Rory Vale',
    email: 'rory@example.test',
    request: 'Wants a callback about pricing.',
    dueDate: today,
    ...overrides,
  })
  expect(res.statusCode, res.body).toBe(201)
  return res.json()
}

describe('GET /api/leads', () => {
  it("lists 25 of the user's own leads, overdue first, then by due date", async () => {
    const res = await get(HANA, '/api/leads')
    expect(res.statusCode).toBe(200)
    const body = leadListResponseSchema.parse(res.json())
    expect(body.pageSize).toBe(25)
    expect(body.items).toHaveLength(25)
    expect(body.total).toBe(await count(`select count(*)::int as n from leads where business_id = $1`, [B.harbourA]))
    expect(new Set(body.items.map((l) => l.businessId))).toEqual(new Set([B.harbourA]))

    const firstNotOverdue = body.items.findIndex((l) => !l.overdue)
    expect(body.items.slice(firstNotOverdue).some((l) => l.overdue)).toBe(false)
    const overdueDates = body.items.filter((l) => l.overdue).map((l) => l.dueDate)
    expect(overdueDates).toEqual([...overdueDates].sort())
  })

  it('counts the summary tiles over every visible lead, whatever the filters', async () => {
    const all = (await get(HANA, '/api/leads')).json()
    const filtered = (await get(HANA, '/api/leads?status=booked&q=zzzz')).json()
    expect(filtered.counts).toEqual(all.counts)
    expect(all.counts.new).toBe(await count(`select count(*)::int as n from leads where business_id = $1 and status = 'new'`, [B.harbourA]))
    expect(all.counts.booked).toBe(await count(`select count(*)::int as n from leads where business_id = $1 and status = 'booked'`, [B.harbourA]))
  })

  it('pages without overlap and refuses pages over 100 rows', async () => {
    const p1 = (await get(HANA, '/api/leads?page=1')).json().items.map((l) => l.id)
    const p2 = (await get(HANA, '/api/leads?page=2')).json().items.map((l) => l.id)
    expect(p1.filter((id) => p2.includes(id))).toEqual([])
    expect((await get(HANA, '/api/leads?pageSize=101')).statusCode).toBe(400)
  })

  it('filters by tab, status, channel, owner and search', async () => {
    const overdue = (await get(HANA, '/api/leads?tab=overdue&pageSize=100')).json()
    expect(overdue.items.every((l) => l.overdue)).toBe(true)
    expect(overdue.total).toBe(overdue.counts.overdue)

    const mine = (await get(HANA, '/api/leads?tab=mine&pageSize=100')).json()
    expect(mine.items.every((l) => l.ownerId === U.harbourA)).toBe(true)

    // Open: not booked or closed. Done: booked or closed. Together they are every lead.
    const open = (await get(HANA, '/api/leads?tab=open&pageSize=100')).json()
    const done = (await get(HANA, '/api/leads?tab=done&pageSize=100')).json()
    const all = (await get(HANA, '/api/leads?pageSize=100')).json()
    expect(open.items.every((l) => !['booked', 'closed'].includes(l.status))).toBe(true)
    expect(done.items.every((l) => ['booked', 'closed'].includes(l.status))).toBe(true)
    expect(open.total + done.total).toBe(all.total)
    expect([open.counts.open, open.counts.done]).toEqual([open.total, done.total])

    const unowned = (await get(HANA, '/api/leads?owner=none&pageSize=100')).json()
    expect(unowned.items.every((l) => l.ownerId === null)).toBe(true)

    const status = (await get(HANA, '/api/leads?status=follow_up_due&channel=phone&pageSize=100')).json()
    expect(status.items.every((l) => l.status === 'follow_up_due' && l.channel === 'phone')).toBe(true)

    const target = (await get(HANA, '/api/leads')).json().items[3]
    const byRef = (await get(HANA, `/api/leads?q=${target.ref.toLowerCase()}`)).json()
    expect(byRef.items.map((l) => l.id)).toEqual([target.id])
    expect((await get(HANA, '/api/leads?q=%25')).json().total).toBe(0) // % is matched literally
  })

  it('lets staff with two businesses pick one, and refuses a business they are not in', async () => {
    const both = (await get(OMAR, '/api/leads?pageSize=100')).json()
    expect(new Set(both.items.map((l) => l.businessId))).toEqual(new Set([B.harbourA, B.harbourB]))
    const onlyB = (await get(OMAR, `/api/leads?businessId=${B.harbourB}&pageSize=100`)).json()
    expect(onlyB.items.every((l) => l.businessId === B.harbourB)).toBe(true)
    expect((await get(OMAR, `/api/leads?businessId=${B.maple}`)).statusCode).toBe(404)
    expect((await get(HANA, `/api/leads?businessId=${B.harbourB}`)).statusCode).toBe(404)
  })

  it('shows admins every lead', async () => {
    const res = (await get(ADMIN, '/api/leads')).json()
    expect(res.total).toBe(await count('select count(*)::int as n from leads'))
  })
})

describe('acceptance test 3: a passed due date makes the lead overdue', () => {
  it('moves the lead into Overdue, sorted first, and back out once booked', async () => {
    const lead = await manualLead(HANA, { request: 'Due date test lead.' })
    expect(lead.overdue).toBe(false)

    await db.query('update leads set due_date = $2 where id = $1', [lead.id, addDays(today, -1)])
    const after = (await get(HANA, `/api/leads/${lead.id}`)).json()
    expect(after.overdue).toBe(true)
    const overdueTab = (await get(HANA, '/api/leads?tab=overdue&q=Due date test')).json()
    expect(overdueTab.items.map((l) => l.id)).toEqual([lead.id])
    expect((await get(HANA, '/api/leads?pageSize=100')).json().items.findIndex((l) => l.id === lead.id)).toBeLessThan(
      (await get(HANA, '/api/leads?pageSize=100')).json().items.findIndex((l) => !l.overdue),
    )

    const booked = await call(HANA, 'PATCH', `/api/leads/${lead.id}`, { version: after.version, status: 'booked' })
    expect(booked.json().overdue).toBe(false)

    // In progress: an open status, counted on its own tile and recorded in the history.
    const working = await call(HANA, 'PATCH', `/api/leads/${lead.id}`, { version: booked.json().version, status: 'in_progress', dueDate: today })
    expect(working.statusCode).toBe(200)
    expect(working.json().status).toBe('in_progress')
    const list = (await get(HANA, '/api/leads?tab=open&q=Due date test')).json()
    expect(list.items.map((l) => l.id)).toEqual([lead.id])
    expect(list.counts.inProgress).toBeGreaterThan(0)
    const history = (await get(HANA, `/api/leads/${lead.id}/history`)).json()
    expect(JSON.stringify(history)).toContain('in_progress')
  })
})

describe('acceptance test 7: other businesses', () => {
  it('answers 404 for every lead endpoint, exactly like a missing lead', async () => {
    const other = await firstLead(B.harbourB)
    const missing = crypto.randomUUID()
    for (const [method, suffix, body] of [
      ['GET', ''],
      ['PATCH', '', { version: 1, status: 'closed' }],
      ['GET', '/notes'],
      ['POST', '/notes', { body: 'hi' }],
      ['GET', '/history'],
    ]) {
      const a = await call(HANA, method, `/api/leads/${other}${suffix}`, body)
      const b = await call(HANA, method, `/api/leads/${missing}${suffix}`, body)
      expect(a.statusCode, `${method} ${suffix}`).toBe(404)
      expect(a.body).toBe(b.body)
    }
    expect(await count('select count(*)::int as n from notes where lead_id = $1 and body = $2', [other, 'hi'])).toBe(0)
  })

  it('cannot create a lead in another business', async () => {
    const res = await call(HANA, 'POST', '/api/leads', { businessId: B.maple, name: 'Rory Vale', email: 'r@example.test', request: 'x', dueDate: today })
    expect(res.statusCode).toBe(404)
  })
})

describe('POST /api/leads (manual lead)', () => {
  it('creates a manual lead and records it', async () => {
    const lead = leadSchema.parse(await manualLead(HANA, { ownerId: U.harbourBoth, status: 'assigned', nextAction: 'Call back' }))
    expect(lead).toMatchObject({ channel: 'manual', ownerName: 'Omar Diaz', status: 'assigned', nextAction: 'Call back', dueDate: today, version: 1 })
    const history = (await get(HANA, `/api/leads/${lead.id}/history`)).json()
    expect(history.map((h) => h.action)).toEqual(['lead.created', 'lead.assigned'])
    expect(await count(`select count(*)::int as n from notifications where lead_id = $1 and user_id = $2 and kind = 'lead.assigned'`, [lead.id, U.harbourBoth])).toBe(1)
  })

  it('logs a WhatsApp chat as a lead with the WhatsApp source (Section 10)', async () => {
    // Synthetic viewing request from the WhatsApp walkthrough: the agent sets the next action;
    // nothing is booked until the agent books it.
    const lead = leadSchema.parse(
      await manualLead(HANA, { source: 'whatsapp', request: 'Viewing request for a listing, weekday evening.', nextAction: 'Agent to confirm viewing time' }),
    )
    expect(lead).toMatchObject({ channel: 'whatsapp', status: 'new', nextAction: 'Agent to confirm viewing time' })
    const history = (await get(HANA, `/api/leads/${lead.id}/history`)).json()
    expect(history[0]).toMatchObject({ action: 'lead.created', details: { channel: 'whatsapp' } })
    const list = (await get(HANA, '/api/leads?channel=whatsapp')).json()
    expect(list.items.map((l) => l.id)).toContain(lead.id)
    expect(list.items.every((l) => l.channel === 'whatsapp')).toBe(true)

    const other = await call(HANA, 'POST', '/api/leads', { businessId: B.harbourA, source: 'phone', name: 'Rory Vale', email: 'r@example.test', request: 'x', dueDate: today })
    expect(other.statusCode).toBe(422) // staff may only log manual or WhatsApp leads
  })

  it('checks the fields and the owner', async () => {
    const bad = await call(HANA, 'POST', '/api/leads', { businessId: B.harbourA, name: 'R', request: '', status: 'new' })
    expect(bad.statusCode).toBe(422)
    expect(Object.keys(bad.json().error.fieldErrors)).toEqual(expect.arrayContaining(['name', 'request']))
    const notMember = await call(HANA, 'POST', '/api/leads', { businessId: B.harbourA, name: 'Rory Vale', email: 'r@example.test', request: 'x', dueDate: today, ownerId: U.harbourB })
    expect(notMember.statusCode).toBe(422)
    expect(notMember.json().error.fieldErrors.ownerId).toEqual(['Choose someone from this business.'])
  })
})

describe('PATCH /api/leads/:id', () => {
  it('assigns an owner, logs it and queues their alert; assigning yourself sends none', async () => {
    const lead = await manualLead(HANA)
    const res = await call(HANA, 'PATCH', `/api/leads/${lead.id}`, { version: 1, ownerId: U.harbourBoth, status: 'assigned' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ ownerId: U.harbourBoth, ownerName: 'Omar Diaz', status: 'assigned', version: 2 })
    const history = (await get(HANA, `/api/leads/${lead.id}/history`)).json().map((h) => activityEntrySchema.parse(h))
    expect(history.map((h) => h.action)).toEqual(['lead.created', 'lead.assigned', 'lead.status_changed'])
    expect(history[1].actor).toEqual({ id: U.harbourA, name: 'Hana Lee' })
    expect(history[2].details).toEqual({ from: 'new', to: 'assigned' })

    await call(HANA, 'PATCH', `/api/leads/${lead.id}`, { version: 2, ownerId: U.harbourA })
    const alerts = await db.query('select user_id from notifications where lead_id = $1', [lead.id])
    expect(alerts.rows.map((r) => r.user_id)).toEqual([U.harbourBoth])
  })

  it('refuses a stale version with 409 and the current lead', async () => {
    const lead = await manualLead(HANA)
    await call(OMAR, 'PATCH', `/api/leads/${lead.id}`, { version: 1, nextAction: 'Omar was here' })
    const stale = await call(HANA, 'PATCH', `/api/leads/${lead.id}`, { version: 1, nextAction: 'Hana too' })
    expect(stale.statusCode).toBe(409)
    expect(stale.json().error.code).toBe('conflict')
    expect(leadSchema.parse(stale.json().error.current)).toMatchObject({ nextAction: 'Omar was here', version: 2 })
  })

  it('needs a due date unless Booked or Closed, checked on the merged record', async () => {
    const lead = await manualLead(HANA)
    const noDue = await call(HANA, 'PATCH', `/api/leads/${lead.id}`, { version: 1, dueDate: null })
    expect(noDue.statusCode).toBe(422)
    expect(noDue.json().error.fieldErrors.dueDate).toBeDefined()
    const closed = await call(HANA, 'PATCH', `/api/leads/${lead.id}`, { version: 1, status: 'closed', dueDate: null })
    expect(closed.statusCode).toBe(200)
    const reopen = await call(HANA, 'PATCH', `/api/leads/${lead.id}`, { version: 2, status: 'follow_up_due' })
    expect(reopen.statusCode).toBe(422)
  })

  it('logs contact corrections by field name only', async () => {
    const lead = await manualLead(HANA)
    const res = await call(HANA, 'PATCH', `/api/leads/${lead.id}`, { version: 1, contact: { phone: '416-555-0199' }, request: 'Corrected request' })
    expect(res.json().contact).toMatchObject({ email: 'rory@example.test', phone: '416-555-0199' })
    const corrected = (await get(HANA, `/api/leads/${lead.id}/history`)).json().find((h) => h.action === 'lead.corrected')
    expect(corrected.details).toEqual({ fields: ['phone', 'request'] })
    expect(JSON.stringify(corrected)).not.toContain('555')

    const noContact = await call(HANA, 'PATCH', `/api/leads/${lead.id}`, { version: 2, contact: { email: null, phone: null } })
    expect(noContact.statusCode).toBe(422)
  })

  it('refuses an owner from another business, and writes without the CSRF token', async () => {
    const lead = await manualLead(HANA)
    expect((await call(HANA, 'PATCH', `/api/leads/${lead.id}`, { version: 1, ownerId: U.maple })).statusCode).toBe(422)
    const s = await as(HANA)
    const noToken = await app.inject({ method: 'PATCH', url: `/api/leads/${lead.id}`, payload: { version: 1, status: 'closed' }, headers: { cookie: s.cookie } })
    expect(noToken.statusCode).toBe(403)
  })
})

describe('notes', () => {
  it('adds notes oldest first and never edits them', async () => {
    const lead = await manualLead(HANA)
    await call(HANA, 'POST', `/api/leads/${lead.id}/notes`, { body: 'First call, no answer.' })
    const second = await call(OMAR, 'POST', `/api/leads/${lead.id}/notes`, { body: 'Left a voicemail.' })
    expect(second.statusCode).toBe(201)
    expect(noteSchema.parse(second.json()).author).toEqual({ id: U.harbourBoth, name: 'Omar Diaz' })
    const notes = (await get(HANA, `/api/leads/${lead.id}/notes`)).json()
    expect(notes.map((n) => n.body)).toEqual(['First call, no answer.', 'Left a voicemail.'])
    expect((await call(HANA, 'POST', `/api/leads/${lead.id}/notes`, { body: '  ' })).statusCode).toBe(422)
    await expect(db.query('update notes set body = $2 where id = $1', [notes[0].id, 'changed'])).rejects.toThrow(/cannot be edited/)
  })
})

describe('GET /api/leads/export', () => {
  it("exports only the user's leads as CSV, with formulas made harmless", async () => {
    await manualLead(HANA, { name: '=HYPERLINK("http://x")', request: 'Formula test' })
    const res = await get(HANA, '/api/leads/export')
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toMatch(/^text\/csv/)
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="leads-\d{4}-\d{2}-\d{2}\.csv"/)
    const lines = res.body.trim().split('\r\n')
    expect(lines[0]).toBe('"Reference","Business","Channel","Created","Contact name","Email","Phone","Request","Owner","Status","Next action","Due date","Overdue"')
    expect(lines.length - 1).toBe(await count('select count(*)::int as n from leads where business_id = $1', [B.harbourA]))
    expect(res.body).not.toContain('Harbour Business B')
    expect(res.body).toContain(`"'=HYPERLINK(""http://x"")"`)
  })

  it('gives lead staff only Deskavo’s own leads (brief: lead staff CSV export)', async () => {
    const res = await get('sales@pulse.test', '/api/leads/export')
    expect(res.statusCode).toBe(200)
    const own = await count('select count(*)::int as n from leads l join businesses b on b.id = l.business_id join tenants t on t.id = b.tenant_id where t.internal')
    expect(own).toBeGreaterThan(0)
    expect(res.body.trim().split('\r\n').length - 1).toBe(own)
    expect(res.body).not.toContain('Harbour Business')
    expect(res.body).not.toContain('Maple Grove')
    const other = await firstLead(B.harbourA)
    expect((await get('sales@pulse.test', `/api/leads/${other}`)).statusCode).toBe(404)
  })

  it('applies the same filters as the list', async () => {
    const res = await get(HANA, '/api/leads/export?tab=overdue')
    const list = (await get(HANA, '/api/leads?tab=overdue')).json()
    expect(res.body.trim().split('\r\n').length - 1).toBe(list.total)
  })
})

describe('GET /api/members', () => {
  it("lists only the people in the user's businesses", async () => {
    const hana = (await get(HANA, '/api/members')).json()
    expect(hana.map((m) => m.name)).toEqual(['Hana Lee', 'Omar Diaz'])
    expect(hana.find((m) => m.name === 'Omar Diaz').businessIds).toEqual([B.harbourA]) // not Business B
    const admin = (await get(ADMIN, '/api/members')).json()
    expect(admin.map((m) => m.name)).not.toContain('Leo Gray') // suspended
    expect(admin.length).toBeGreaterThan(hana.length)
  })
})

describe('alerts (acceptance test 1)', () => {
  it('alerts the Pulse sales staff about a new landing-page inquiry, and sends it', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/inquiries',
      payload: { name: 'Ada Fern', email: 'ada.alert@example.test', request: 'Alert test', consent: true, website: '', idempotencyKey: crypto.randomUUID() },
    })
    expect(res.statusCode).toBe(201)
    const { leadId } = res.json()
    const pending = await db.query(`select user_id, status from notifications where lead_id = $1 and kind = 'lead.new'`, [leadId])
    expect(pending.rows).toEqual([{ user_id: U.pulseSales, status: 'pending' }])

    await app.notifier.deliverPending()
    const sent = await db.query('select status, attempts from notifications where lead_id = $1', [leadId])
    expect(sent.rows).toEqual([{ status: 'sent', attempts: 1 }])
  })

  it('retries failed sends, logs each failure, and gives up after the last attempt', async () => {
    let clock = Date.now()
    let failing = true
    const flaky = buildApp({
      db,
      autoDeliver: false,
      notificationSender: { send: async () => { if (failing) throw Object.assign(new Error('smtp down'), { code: 'smtp_down' }) } },
    })
    // Its own notifier, with a clock we can move past the retry delays.
    const { createNotifier } = await import('../src/notifications.js')
    const notifier = createNotifier({ db, sender: flaky.notifier.sender, now: () => clock })
    await flaky.close()

    const lead = await manualLead(HANA, { ownerId: U.harbourBoth, request: 'Retry test' })
    clock = Date.now() + 1000 // the alert is due from the moment it was written
    const statusOf = async () => (await db.query('select status, attempts, last_error from notifications where lead_id = $1', [lead.id])).rows[0]
    const failures = async () =>
      (await db.query(`select level, details from activity_log where entity_id = $1 and action = 'notification.failed' order by id`, [lead.id])).rows

    await notifier.deliverPending()
    expect(await statusOf()).toEqual({ status: 'pending', attempts: 1, last_error: 'smtp_down' })
    expect(await failures()).toEqual([{ level: 'warning', details: { kind: 'lead.assigned', channel: 'email', attempt: 1, willRetry: true } }])

    await notifier.deliverPending() // not due yet
    expect((await statusOf()).attempts).toBe(1)

    failing = false
    clock += 60_001
    await notifier.deliverPending()
    expect(await statusOf()).toMatchObject({ status: 'sent', attempts: 2 })
    const retried = await db.query(`select details from activity_log where entity_id = $1 and action = 'notification.retried'`, [lead.id])
    expect(retried.rows[0].details).toMatchObject({ attempt: 2, delivered: true })

    failing = true
    const lead2 = await manualLead(HANA, { ownerId: U.harbourBoth, request: 'Give-up test' })
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await notifier.deliverPending()
      clock += 10 * 60_000
    }
    const final = await db.query('select status, attempts from notifications where lead_id = $1', [lead2.id])
    expect(final.rows[0]).toEqual({ status: 'failed', attempts: MAX_ATTEMPTS })
    const last = await db.query(`select level, details from activity_log where entity_id = $1 and action = 'notification.failed' order by id desc limit 1`, [lead2.id])
    expect(last.rows[0]).toMatchObject({ level: 'error', details: { willRetry: false } })
  })
})
