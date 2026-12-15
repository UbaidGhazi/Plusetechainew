// npm run db:migrate | db:seed | db:reset
// Uses DATABASE_URL when set; otherwise a local PGlite database in <repo>/.data/pglite.
// Seeds Deskavo as the one business (no sample data). Add --sample for the test businesses
// (Harbour Group, Maple Grove Realty and their sample leads): npm run db:reset -- --sample
import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDb, migrate, seed, seedDeskavo, DESKAVO_LOGINS } from '../index.js'

const command = process.argv[2]
const sample = process.argv.includes('--sample')
const dataDir = fileURLToPath(new URL('../../../.data/pglite', import.meta.url))
const target = process.env.DATABASE_URL ? 'DATABASE_URL' : dataDir

if (!['migrate', 'seed', 'reset'].includes(command)) {
  console.error('Usage: node scripts/cli.js migrate|seed|reset')
  process.exit(1)
}
if (command === 'reset' && process.env.DATABASE_URL) {
  console.error('Refusing to reset a DATABASE_URL database. Reset only works on the local PGlite folder.')
  process.exit(1)
}

if (command === 'reset') await rm(dataDir, { recursive: true, force: true })
if (!process.env.DATABASE_URL) await mkdir(path.dirname(dataDir), { recursive: true })
const db = await createDb({ dataDir })
try {
  const applied = await migrate(db)
  console.log(`[db] ${target}`)
  console.log(`[db] migrations applied: ${applied.length ? applied.join(', ') : 'none (up to date)'}`)
  if (command !== 'migrate') {
    const { rows } = await db.query('select count(*)::int as n from tenants')
    if (rows[0].n > 0) {
      console.log('[db] already seeded; run db:reset to start over')
    } else {
      const s = sample ? await seed(db) : await seedDeskavo(db)
      const count = async (t) => (await db.query(`select count(*)::int as n from ${t}`)).rows[0].n
      const tables = ['plans', 'tenants', 'businesses', 'users', 'memberships', 'channels', 'faq_sets', 'faqs', 'leads', 'notes', 'usage_events', 'activity_log']
      console.log(sample ? `[db] seeded the sample businesses for ${s.today}:` : '[db] seeded Deskavo as the one business (no sample data):')
      for (const t of tables) console.log(`       ${t.padEnd(14)} ${await count(t)}`)
      const { rows: o } = await db.query(`
        select count(*)::int as n from leads l join businesses b on b.id = l.business_id
        where l.status not in ('booked','closed') and l.due_date < (now() at time zone b.time_zone)::date`)
      console.log(`       overdue leads  ${o[0].n}`)
      if (!sample) {
        console.log('[db] sign in at http://localhost:5173/login with the local dev password (see docs/local-logins.md):')
        for (const l of DESKAVO_LOGINS) console.log(`       ${l.email.padEnd(22)} ${l.role}`)
      }
    }
  }
} finally {
  await db.close()
}
