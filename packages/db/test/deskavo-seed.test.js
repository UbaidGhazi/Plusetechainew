import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createDb, migrate, seedDeskavo, DESKAVO_IDS, DESKAVO_LOGINS } from '@pulse/db'

// The local dashboard's starting data: Deskavo as the one business, nothing sample.
let db
beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seedDeskavo(db)
}, 60_000) // migrations take longer while the whole suite runs
afterAll(() => db?.close())

const count = async (table) => (await db.query(`select count(*)::int as n from ${table}`)).rows[0].n

describe('Deskavo seed', () => {
  it('has Deskavo as the one business, its own account, on a plan', async () => {
    const { rows } = await db.query(
      `select t.id as tenant, t.name as account, t.internal, t.status, t.plan_code, b.id as business, b.name
       from businesses b join tenants t on t.id = b.tenant_id`,
    )
    expect(rows).toEqual([{
      tenant: DESKAVO_IDS.tenant, account: 'Deskavo', internal: true, status: 'active',
      plan_code: 'website_lead_desk', business: DESKAVO_IDS.business, name: 'Deskavo',
    }])
  })

  it('has no sample leads, calls, usage, notes or requests', async () => {
    for (const t of ['leads', 'notes', 'voice_calls', 'usage_events', 'change_requests', 'faq_sets']) {
      expect(await count(t), t).toBe(0)
    }
  })

  it('Deskavo’s business is on its plan, so its owner’s dashboard shows that plan', async () => {
    const { rows } = await db.query('select business_id, plan_code from subscriptions')
    expect(rows).toEqual([{ business_id: DESKAVO_IDS.business, plan_code: 'website_lead_desk' }])
    const { rows: owner } = await db.query(`select tenant_id from users where role = 'owner'`)
    expect(owner).toEqual([{ tenant_id: DESKAVO_IDS.tenant }])
  })

  it('has the three Deskavo logins, and lead staff work Deskavo’s business', async () => {
    const { rows } = await db.query('select email, role, status, mfa_enabled from users order by email')
    expect(rows).toEqual(DESKAVO_LOGINS.map((l) => ({ email: l.email, role: l.role, status: 'active', mfa_enabled: true })).sort((a, b) => a.email.localeCompare(b.email)))
    const { rows: m } = await db.query('select business_id from memberships m join users u on u.id = m.user_id where u.role = $1', ['lead_staff'])
    expect(m).toEqual([{ business_id: DESKAVO_IDS.business }])
  })

  it('has every plan, the form and the website chat', async () => {
    expect(await count('plans')).toBeGreaterThanOrEqual(8)
    const { rows } = await db.query('select kind, state from channels order by kind')
    expect(rows).toEqual([{ kind: 'form', state: 'on' }, { kind: 'web_chat', state: 'on' }])
  })
})
