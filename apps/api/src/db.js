import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { createDb, migrate, seed } from '@pulse/db'

const LOCAL_DIR = fileURLToPath(new URL('../../../.data/pglite', import.meta.url))

/**
 * DATABASE_URL     -> real Postgres (staging, live). Migrations run on start; no seeding.
 * DB_MEMORY=true   -> fresh in-memory PGlite, migrated and seeded (tests, e2e).
 * otherwise        -> local PGlite in .data/pglite, migrated, seeded once if empty (dev).
 */
export async function openDatabase(env = process.env) {
  if (env.DATABASE_URL) {
    const db = await createDb({ url: env.DATABASE_URL })
    await migrate(db)
    return db
  }
  const memory = env.DB_MEMORY === 'true'
  if (!memory) await mkdir(path.dirname(LOCAL_DIR), { recursive: true })
  const db = await createDb({ url: '', dataDir: memory ? undefined : LOCAL_DIR })
  await migrate(db)
  const { rows } = await db.query('select count(*)::int as n from tenants')
  if (rows[0].n === 0) await seed(db)
  return db
}
