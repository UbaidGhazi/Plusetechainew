// One small interface over two drivers:
//   DATABASE_URL set  -> real Postgres through `pg` (staging, Supabase)
//   otherwise         -> PGlite: Postgres compiled to WASM, in memory or in a local folder
// Both expose query(sql, params) -> { rows }, exec(sql) for multi-statement scripts,
// transaction(fn), together(fn), and close(). together(fn) is for reads that do not wait for each other:
// they go out at once on one connection, so a page with ten of them waits for the network once.
// It is not a transaction.
import { readFileSync } from 'node:fs'

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']

/**
 * Settings for the `pg` pool. A database on another machine is always reached over TLS with its
 * certificate checked, whatever the URL says. Supabase signs with its own authority: download its
 * certificate (Database settings, SSL) and point DATABASE_CA_FILE at it.
 */
export function poolConfig(url, { caFile } = {}, types) {
  const parsed = new URL(url)
  // These would override the ssl setting below.
  for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'ssl', 'uselibpqcompat']) parsed.searchParams.delete(key)
  const local = LOCAL_HOSTS.includes(parsed.hostname)
  return {
    connectionString: parsed.href,
    ssl: local ? false : { rejectUnauthorized: true, ...(caFile ? { ca: readFileSync(caFile, 'utf8') } : {}) },
    connectionTimeoutMillis: 8_000,
    // A new TLS connection takes seconds from far away: keep the ones we have for a while.
    idleTimeoutMillis: 5 * 60_000,
    keepAlive: true,
    // Queries started together on one connection are sent together (see together below).
    pipeline: true,
    ...(types ? { types: sameTypes(types) } : {}),
  }
}

const INT8 = 20
const DATE = 1082
/** Reads values as PGlite does. pg's own way makes a date midnight on this computer: the day before, in UTC, east of it. */
function sameTypes(types) {
  return {
    getTypeParser(oid, format) {
      if (format !== 'binary' && oid === INT8) return Number
      if (format !== 'binary' && oid === DATE) return (v) => new Date(`${v}T00:00:00.000Z`)
      return types.getTypeParser(oid, format)
    },
  }
}

// pg gives a timeout while connecting no code, only a message.
const dropped = (err) => LOST.has(err?.code) || /connection timeout|terminated unexpectedly|before secure TLS/i.test(err?.message ?? '')
const LOST = new Set(['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE', 'EAI_AGAIN', 'ENETUNREACH'])
/** Opens a connection, trying again when the network drops it. Nothing has run yet, so this is safe. */
export async function connectWithRetry(connect, { waits = [250, 1000], sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  for (let i = 0; ; i++) {
    try {
      return await connect()
    } catch (err) {
      if (i >= waits.length || !dropped(err)) throw err
      await sleep(waits[i])
    }
  }
}

export async function createDb({ url = process.env.DATABASE_URL, caFile = process.env.DATABASE_CA_FILE, dataDir } = {}) {
  if (url) {
    const { default: pg } = await import('pg')
    const pool = new pg.Pool(poolConfig(url, { caFile }, pg.types))
    // A dropped idle connection is replaced on the next query; without a listener it would stop the server.
    pool.on('error', (err) => console.warn(`[db] idle connection lost (${err.code ?? 'error'})`))
    // The same for a connection in use: its query fails and is reported there, the server goes on.
    pool.on('connect', (client) => client.on('error', () => {}))
    const connect = () => connectWithRetry(() => pool.connect())
    const query = async (sql, params) => {
      const client = await connect()
      let failed
      try {
        return await client.query(sql, params)
      } catch (err) {
        failed = err
        throw err
      } finally {
        client.release(failed)
      }
    }
    return {
      driver: 'pg',
      query,
      exec: (sql) => query(sql),
      async together(fn) {
        const client = await connect()
        const sent = []
        const run = (sql, params) => {
          const result = client.query(sql, params)
          sent.push(result)
          return result
        }
        try {
          return await fn({ query: run })
        } finally {
          // If one failed, the others may still be on their way: hand the connection back when it is quiet.
          await Promise.allSettled(sent)
          client.release()
        }
      },
      async transaction(fn) {
        const client = await connect()
        let lost
        try {
          await client.query('begin')
          const result = await fn({ query: (s, p) => client.query(s, p), exec: (s) => client.query(s) })
          await client.query('commit')
          return result
        } catch (err) {
          // A connection that cannot roll back is thrown away, not reused.
          await client.query('rollback').catch((e) => { lost = e })
          throw err
        } finally {
          client.release(lost)
        }
      },
      close: () => pool.end(),
    }
  }

  const { PGlite } = await import('@electric-sql/pglite')
  // pgvector, for the website agent's knowledge search (real Postgres and Supabase have it built in).
  const { vector } = await import('@electric-sql/pglite-pgvector')
  const db = new PGlite({ ...(dataDir ? { dataDir } : {}), extensions: { vector } })
  await db.waitReady
  return {
    driver: 'pglite',
    query: (sql, params) => db.query(sql, params),
    exec: (sql) => db.exec(sql),
    together: (fn) => fn({ query: (sql, params) => db.query(sql, params) }),
    transaction: (fn) => db.transaction((tx) => fn({ query: (s, p) => tx.query(s, p), exec: (s) => tx.exec(s) })),
    close: () => db.close(),
  }
}
