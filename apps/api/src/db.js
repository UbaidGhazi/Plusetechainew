import { mkdir, rename } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { createDb, migrate, seed, seedDeskavo } from '@pulse/db'

const LOCAL_DIR = fileURLToPath(new URL('../../../.data/pglite', import.meta.url))

/**
 * DATABASE_URL     -> real Postgres (staging, live). Migrations run on start; no seeding.
 * DB_MEMORY=true   -> fresh in-memory PGlite, migrated and seeded with the sample businesses (tests, e2e).
 * otherwise        -> local PGlite in .data/pglite, migrated, seeded once if empty with Deskavo
 *                     as the one business (dev; DEV_SEED=sample for the sample businesses).
 */
export async function openDatabase(env = process.env) {
  if (env.DATABASE_URL) {
    const db = await createDb({ url: env.DATABASE_URL })
    await migrate(db)
    return db
  }
  const memory = env.DB_MEMORY === 'true'
  if (!memory) await mkdir(path.dirname(LOCAL_DIR), { recursive: true })
  const db = memory ? await createDb({ url: '' }) : await openLocal()
  await migrate(db)
  const { rows } = await db.query('select count(*)::int as n from tenants')
  if (rows[0].n === 0) await (memory || env.DEV_SEED === 'sample' ? seed(db) : seedDeskavo(db))
  return db
}

/**
 * The local dev database. A dev API that was killed instead of stopped (the desktop app closing,
 * a watch restart) can leave .data/pglite unreadable, and then every sign-in fails. In that case
 * the folder is moved aside (kept, not deleted) and a fresh one is seeded, so dev always starts.
 */
async function openLocal() {
  try {
    return await createDb({ url: '', dataDir: LOCAL_DIR })
  } catch (err) {
    const aside = `${LOCAL_DIR}-damaged-${new Date().toISOString().replace(/[:.]/g, '-')}`
    await rename(LOCAL_DIR, aside)
    console.warn(`[db] local database could not be opened (${err.message}); moved to ${aside} and starting fresh`)
    return createDb({ url: '', dataDir: LOCAL_DIR })
  }
}
