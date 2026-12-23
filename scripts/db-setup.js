// First-time setup of an empty hosted database (Supabase): npm run db:setup -- --email you@company.com --name "Your Name"
//
// Makes the tables, Deskavo's own business and the first admin, then prints a one-time link where
// that admin chooses a password. Nothing is emailed, and there are no demo accounts. It stops
// without changing anything when the database already holds tables that are not ours.
// Running it again only prints a new link, as long as that admin has not set a password yet.
import { pathToFileURL } from 'node:url'
import { createDb, migrate, seed, buildDeskavoSeed, DESKAVO_IDS } from '@pulse/db'
import { createPasswordLinks, LINK_HOURS } from '../apps/api/src/auth/passwords.js'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export async function setupDatabase(db, { email, name, now = new Date() }) {
  const address = String(email ?? '').trim().toLowerCase()
  if (!EMAIL.test(address) || !String(name ?? '').trim()) throw new Error('Give the first admin: --email you@company.com --name "Your Name"')

  const { rows: tables } = await db.query(
    `select c.relname as name from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') order by 1`,
  )
  if (tables.length && !tables.some((t) => t.name === 'schema_migrations')) {
    throw new Error(`This database is already used for something else (${tables.slice(0, 8).map((t) => t.name).join(', ')}). Nothing was changed.`)
  }

  const applied = await migrate(db)
  const { rows: [{ n }] } = await db.query('select count(*)::int as n from tenants')
  if (n === 0) {
    await seed(db, {
      now,
      build: (opts) => {
        const s = buildDeskavoSeed(opts)
        return {
          ...s,
          businesses: s.businesses.map((b) => ({ ...b, callbackInbox: address, fallbackDestination: address })),
          users: [{ ...s.users.find((u) => u.role === 'admin'), email: address, name: String(name).trim(), mfaEnabled: false }],
          memberships: [],
        }
      },
    })
  }
  const { rows: [admin] } = await db.query(`select id, password_hash from users where email = $1 and role = 'admin' and status = 'active'`, [address])
  if (!admin) throw new Error('The database is already set up, with another admin. That admin can add people in Users.')
  const token = admin.password_hash ? null : await createPasswordLinks({ db }).issue(db, admin.id, 'invite')
  return { applied, businessId: DESKAVO_IDS.business, token }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const option = (key) => { const i = process.argv.indexOf(`--${key}`); return i < 0 ? undefined : process.argv[i + 1] }
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is empty in .env: this command is for a hosted database.')
    process.exit(1)
  }
  let db
  try {
    db = await createDb({})
    const done = await setupDatabase(db, { email: option('email'), name: option('name') })
    console.log(`Tables ready (${done.applied.length} migrations applied now).`)
    console.log(`Put this in .env:  INQUIRY_BUSINESS_ID=${done.businessId}`)
    const base = (process.env.DASHBOARD_URL || 'http://localhost:5173').replace(/\/+$/, '')
    console.log(done.token
      ? `Start the app, then open this link to choose the admin password (works once, ${LINK_HOURS.invite} hours; do not share it):\n${base}/set-password?token=${encodeURIComponent(done.token)}`
      : 'The admin already has a password: sign in as usual.')
  } catch (err) {
    // Never the connection string: it holds the password.
    const certificate = /certificate|self.signed/i.test(err.message)
    console.error(certificate ? `The database's certificate could not be checked (${err.message}). Set DATABASE_CA_FILE to the certificate from Supabase.` : err.message || err.code)
    process.exitCode = 1
  } finally {
    await db?.close()
  }
}
