import { readdirSync } from 'node:fs'
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createDb, migrate, seed, IDS } from '@pulse/db'

// Fresh in-memory PGlite per file: real Postgres, no install needed.
let db
let s
const NOW = new Date('2026-12-06T15:00:00Z')

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  s = await seed(db, { now: NOW })
}, 60_000)
afterAll(() => db?.close())

const count = async (table) => (await db.query(`select count(*)::int as n from ${table}`)).rows[0].n
const lead = (overrides = {}) => ({
  business_id: IDS.businesses.harbourA,
  channel: 'manual',
  contact_name: 'Test Person',
  contact_email: 'test@example.test',
  contact_phone: null,
  request: 'Testing constraints',
  status: 'new',
  due_date: '2026-12-10',
  ...overrides,
})
const insertLead = (row) => {
  const cols = Object.keys(row)
  return db.query(`insert into leads (${cols.join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')}) returning *`, Object.values(row))
}

describe('migrations', () => {
  it('records each migration and changes nothing on a second run', async () => {
    const { rows } = await db.query('select name from schema_migrations order by name')
    expect(rows.map((r) => r.name)).toEqual(readdirSync(new URL('../migrations', import.meta.url)).filter((f) => f.endsWith('.sql')).sort())
    expect(await migrate(db)).toEqual([])
  })
})

describe('seed', () => {
  it('loads every table with the expected counts', async () => {
    expect(await count('plans')).toBe(8)
    expect(await count('tenants')).toBe(3)
    expect(await count('businesses')).toBe(4)
    expect(await count('users')).toBe(7)
    expect(await count('memberships')).toBe(7)
    expect(await count('channels')).toBe(7)
    expect(await count('leads')).toBe(93)
    expect(await count('notes')).toBe(s.notes.length)
    expect(await count('usage_events')).toBe(s.usageEvents.length)
    expect(await count('activity_log')).toBe(s.activity.length)
  })

  it('is deterministic for the same moment', async () => {
    const { buildSeed } = await import('@pulse/db')
    expect(buildSeed({ now: NOW })).toEqual(buildSeed({ now: NOW }))
  })

  it('has overdue leads in every customer business', async () => {
    const { rows } = await db.query(`
      select b.name, count(*)::int as overdue
      from leads l join businesses b on b.id = l.business_id
      where l.status not in ('booked','closed') and l.due_date < $1::date
      group by b.name order by b.name`, [s.today])
    expect(rows.map((r) => r.name)).toEqual(['Harbour Business A', 'Harbour Business B', 'Maple Grove Realty', 'Pulse Tech AI Sales'])
    for (const r of rows) expect(r.overdue).toBeGreaterThan(0)
  })

  it('puts usage at the 80% warning for Harbour A this cycle', async () => {
    const { rows } = await db.query(
      `select sum(quantity)::float as used from usage_events
       where business_id = $1 and kind = 'voice_minutes' and occurred_at >= '2026-12-01' and occurred_at < '2027-01-01'`,
      [IDS.businesses.harbourA],
    )
    expect(rows[0].used).toBe(84)
  })

  it('continues lead references after the seeded ones', async () => {
    const { rows } = await insertLead(lead())
    expect(rows[0].ref).toBe('PL-001094')
    await db.query('delete from leads where id = $1', [rows[0].id])
  })

  it('keeps tenants apart: Maple staff have no Harbour memberships', async () => {
    const { rows } = await db.query(
      `select b.tenant_id from memberships m join businesses b on b.id = m.business_id where m.user_id = $1`,
      [IDS.users.maple],
    )
    expect(new Set(rows.map((r) => r.tenant_id))).toEqual(new Set([IDS.tenants.maple]))
  })

  it('works out today in the business time zone in SQL', async () => {
    const { rows } = await db.query(`select ('2026-12-06T03:00:00Z'::timestamptz at time zone 'America/Toronto')::date::text as d`)
    expect(rows[0].d).toBe('2026-12-05')
  })
})

describe('constraints', () => {
  it.each([
    ['no email or phone', { contact_email: null, contact_phone: null }, /leads_contact_required/],
    ['unknown status', { status: 'won' }, /check/],
    ['missing due date while open', { due_date: null }, /leads_due_date_required/],
    ['next action over 200', { next_action: 'x'.repeat(201) }, /check/],
    ['request over 1,000', { request: 'x'.repeat(1001) }, /check/],
    ['unknown channel', { channel: 'fax' }, /check/],
  ])('rejects a lead with %s', async (_, change, error) => {
    await expect(insertLead(lead(change))).rejects.toThrow(error)
  })

  it('allows no due date once Booked or Closed', async () => {
    const { rows } = await insertLead(lead({ status: 'booked', due_date: null }))
    expect(rows[0].status).toBe('booked')
    await db.query('delete from leads where id = $1', [rows[0].id])
  })

  it('makes one lead per idempotency key', async () => {
    const key = crypto.randomUUID()
    const { rows } = await insertLead(lead({ idempotency_key: key }))
    await expect(insertLead(lead({ idempotency_key: key }))).rejects.toThrow(/unique|duplicate/i)
    await db.query('delete from leads where id = $1', [rows[0].id])
  })

  it('counts a provider event once', async () => {
    const insert = () =>
      db.query(
        `insert into usage_events (business_id, channel_kind, kind, quantity, occurred_at, provider_event_id)
         values ($1, 'voice', 'voice_minutes', 2, now(), 'dup-event-1')`,
        [IDS.businesses.harbourA],
      )
    await insert()
    await expect(insert()).rejects.toThrow(/unique|duplicate/i)
  })

  it('keeps notes and the activity log add-only', async () => {
    const { rows } = await db.query('select id from notes limit 1')
    await expect(db.query(`update notes set body = 'changed' where id = $1`, [rows[0].id])).rejects.toThrow(/cannot be edited/)
    await expect(db.query(`update activity_log set action = 'x' where id = (select min(id) from activity_log)`)).rejects.toThrow(/cannot be edited/)
  })

  it('allows at most 25 FAQs in a set', async () => {
    const { rows } = await db.query('select id from faq_sets limit 1')
    await expect(
      db.query(`insert into faqs (faq_set_id, position, question, answer) values ($1, 26, 'Q?', 'A.')`, [rows[0].id]),
    ).rejects.toThrow(/check/)
  })

  it('allows one channel of each kind per business', async () => {
    await expect(
      db.query(`insert into channels (business_id, kind) values ($1, 'voice')`, [IDS.businesses.harbourA]),
    ).rejects.toThrow(/unique|duplicate/i)
  })

  it('stores emails in lowercase only', async () => {
    await expect(
      db.query(`insert into users (email, name, role) values ('Upper@Example.test', 'X', 'lead_staff')`),
    ).rejects.toThrow(/check/)
  })

  it('gives each subscriber business a plan, and Pulse’s own business none', async () => {
    const { rows } = await db.query('select business_id, plan_code from subscriptions order by plan_code')
    expect(rows.map((r) => r.plan_code)).toEqual(['ai_receptionist', 'ai_receptionist', 'website_lead_desk'])
    expect(rows.map((r) => r.business_id)).not.toContain(IDS.businesses.pulse)
  })

  it('ties subscriber roles to a tenant and keeps Pulse roles without one', async () => {
    await expect(
      db.query(`insert into users (email, name, role) values ('o@example.test', 'O', 'owner')`),
    ).rejects.toThrow(/check/)
    await expect(
      db.query(`insert into users (email, name, role, tenant_id) values ('l@example.test', 'L', 'lead_staff', $1)`, [IDS.tenants.maple]),
    ).rejects.toThrow(/check/)
    await expect(
      db.query(`insert into users (email, name, role) values ('s@example.test', 'S', 'staff')`),
    ).rejects.toThrow(/check/)
  })
})

describe('together', () => {
  it('gives each read started at once its own answer, and reports a failed one', async () => {
    const both = await db.together((q) => Promise.all([q.query('select 1 as n'), q.query('select $1::int as n', [2])]))
    expect(both.map((r) => r.rows[0].n)).toEqual([1, 2])
    await expect(db.together((q) => Promise.all([q.query('select 1'), q.query('select nope')]))).rejects.toThrow(/nope/)
  })
})
