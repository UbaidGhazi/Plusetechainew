import { readdir, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations/', import.meta.url))

/**
 * Applies migrations/NNN_name.sql in order, each in its own transaction, and records them in
 * schema_migrations. Already-applied files are skipped, so running it twice changes nothing.
 * Returns the names applied this run.
 */
export async function migrate(db, { dir = MIGRATIONS_DIR } = {}) {
  await db.exec(`create table if not exists schema_migrations (
    name text primary key,
    applied_at timestamptz not null default now()
  )`)
  const { rows } = await db.query('select name from schema_migrations')
  const done = new Set(rows.map((r) => r.name))

  const files = (await readdir(dir)).filter((f) => /^\d{3}_.+\.sql$/.test(f)).sort()
  const applied = []
  for (const file of files) {
    if (done.has(file)) continue
    const sql = await readFile(path.join(dir, file), 'utf8')
    await db.transaction(async (tx) => {
      await tx.exec(sql)
      await tx.query('insert into schema_migrations (name) values ($1)', [file])
    })
    applied.push(file)
  }
  await closeToOthers(db)
  return applied
}

/**
 * Row level security, with no policies, on every table. Only our API reads the database, as the
 * tables' owner, which this does not limit. It shuts out Supabase's public Data API, should
 * someone turn it on.
 */
async function closeToOthers(db) {
  const { rows } = await db.query(
    `select c.oid::regclass::text as name from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity
        and pg_get_userbyid(c.relowner) = current_user`,
  )
  for (const { name } of rows) await db.exec(`alter table ${name} enable row level security`)
}
