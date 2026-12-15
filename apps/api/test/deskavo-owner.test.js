import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createDb, migrate, seedDeskavo, DESKAVO_IDS } from '@pulse/db'
import { businessesFor } from '../src/auth/plugin.js'

// Deskavo uses its own product: its owner login sees Deskavo's business dashboard, like a subscriber.

let db
beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seedDeskavo(db)
}, 60_000)
afterAll(() => db?.close())

describe('Deskavo’s owner', () => {
  it('sees Deskavo’s business with its plan’s screens', async () => {
    const [b, ...rest] = await businessesFor(db, { user_id: DESKAVO_IDS.users.owner, role: 'owner', tenant_id: DESKAVO_IDS.tenant })
    expect(rest).toEqual([])
    expect(b).toMatchObject({ id: DESKAVO_IDS.business, name: 'Deskavo', planCode: 'website_lead_desk' })
    expect(b.screens).toEqual(expect.arrayContaining(['leads']))
    expect(b.screens.length).toBeGreaterThan(1)
  })

  it('an owner of another account does not see Deskavo’s business', async () => {
    const { rows: [t] } = await db.query(`insert into tenants (name, status, plan_code, plan_version, monthly_rate_cents, activation_date) select 'Other', 'active', code, version, 0, current_date from plans limit 1 returning id`)
    expect(await businessesFor(db, { user_id: crypto.randomUUID(), role: 'owner', tenant_id: t.id })).toEqual([])
  })
})
