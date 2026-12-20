import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createDb, migrate, seed } from '@pulse/db'
import { revenueSummary } from '../src/revenue.js'

// Admin overview revenue (docs/leads-revenue-agents-plan.md, part 2): plan value per account, from
// activation until cancellation; Deskavo's own account, suspended and onboarding accounts left out.
// Measured as the change from the seeded accounts, so the seed can change without breaking this.

const TODAY = '2026-12-20'
let db
let before

async function account({ name, rate, setup = 0, activation, status = 'active', cancelledAt = null, internal = false, businesses = 1 }) {
  const { rows: [plan] } = await db.query(`select code, version from plans where code = 'website_lead_desk' limit 1`)
  const { rows: [t] } = await db.query(
    `insert into tenants (name, status, plan_code, plan_version, setup_fee_cents, monthly_rate_cents, activation_date, cancelled_at, internal)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
    [name, status, plan.code, plan.version, setup, rate, activation, cancelledAt, internal],
  )
  for (let i = 0; i < businesses; i++) await db.query('insert into businesses (tenant_id, name) values ($1, $2)', [t.id, `${name} ${i + 1}`])
}

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  before = await revenueSummary(db, { today: TODAY })
  await account({ name: 'Rev Oct', rate: 3900, setup: 9900, activation: '2026-10-05', businesses: 2 })
  await account({ name: 'Rev Dec', rate: 9900, setup: 4900, activation: '2026-12-03' })
  await account({ name: 'Rev Gone', rate: 5000, activation: '2026-09-01', status: 'cancelled', cancelledAt: '2026-11-15' })
  await account({ name: 'Rev Paused', rate: 7000, activation: '2026-08-01', status: 'suspended' })
  await account({ name: 'Rev Setup', rate: 7000, activation: '2026-12-10', status: 'onboarding' })
  await account({ name: 'Rev Own', rate: 100000, activation: '2026-01-01', internal: true })
}, 60_000)
afterAll(() => db?.close())

describe('revenueSummary', () => {
  it('counts active accounts only, with this month’s setup fees and new accounts', async () => {
    const now = await revenueSummary(db, { today: TODAY })
    expect(now.mrrCents - before.mrrCents).toBe(3900 + 9900)
    expect(now.setupFeesThisMonthCents - before.setupFeesThisMonthCents).toBe(4900)
    expect(now.newThisMonth - before.newThisMonth).toBe(1)
    expect(now.payingBusinesses - before.payingBusinesses).toBe(3)
    expect(now).toMatchObject({ currency: 'CAD', basis: 'plan_value' })
    const plan = now.byPlan.find((p) => p.planCode === 'website_lead_desk')
    const planBefore = before.byPlan.find((p) => p.planCode === 'website_lead_desk') ?? { accounts: 0, businesses: 0, mrrCents: 0 }
    expect([plan.accounts - planBefore.accounts, plan.businesses - planBefore.businesses, plan.mrrCents - planBefore.mrrCents]).toEqual([2, 3, 13800])
    expect(plan.planName).toBe('Website Lead Desk')
  })

  it('charts the last 12 months and weeks, counting an account until it was cancelled', async () => {
    const now = await revenueSummary(db, { today: TODAY })
    expect(now.monthly).toHaveLength(12)
    expect(now.weekly).toHaveLength(12)
    const month = (list, start) => list.find((m) => m.start === start)
    const delta = (start) => month(now.monthly, start).mrrCents - month(before.monthly, start).mrrCents
    expect(delta('2026-09-01')).toBe(5000) // only the account cancelled later
    expect(delta('2026-10-01')).toBe(5000 + 3900)
    expect(delta('2026-11-01')).toBe(3900) // cancelled on 15 Nov
    expect(delta('2026-12-01')).toBe(3900 + 9900)
    expect(month(now.monthly, '2026-12-01').newAccounts - month(before.monthly, '2026-12-01').newAccounts).toBe(1)
    expect(now.weekly.at(-1).start).toBe('2026-12-14') // the Monday of this week
  })
})
