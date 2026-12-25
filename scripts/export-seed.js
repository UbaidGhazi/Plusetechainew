// Prints the local seed data as [[sql, params], ...] for the Python server's tests and local database:
//   node scripts/export-seed.js sample|deskavo [now, ISO]
import { seed, seedDeskavo } from '@pulse/db'

const [kind = 'deskavo', now] = process.argv.slice(2)
const statements = []
const tx = { query: async (sql, params = []) => { statements.push([sql, params]); return { rows: [] } } }
await (kind === 'sample' ? seed : seedDeskavo)({ transaction: (fn) => fn(tx) }, { now: now ? new Date(now) : new Date() })
process.stdout.write(JSON.stringify(statements))
