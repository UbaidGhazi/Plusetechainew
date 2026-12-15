// One small interface over two drivers:
//   DATABASE_URL set  -> real Postgres through `pg` (staging, Supabase)
//   otherwise         -> PGlite: Postgres compiled to WASM, in memory or in a local folder
// Both expose query(sql, params) -> { rows }, exec(sql) for multi-statement scripts,
// transaction(fn), and close().

export async function createDb({ url = process.env.DATABASE_URL, dataDir } = {}) {
  if (url) {
    const { default: pg } = await import('pg')
    const pool = new pg.Pool({ connectionString: url })
    return {
      driver: 'pg',
      query: (sql, params) => pool.query(sql, params),
      exec: (sql) => pool.query(sql),
      async transaction(fn) {
        const client = await pool.connect()
        try {
          await client.query('begin')
          const result = await fn({ query: (s, p) => client.query(s, p), exec: (s) => client.query(s) })
          await client.query('commit')
          return result
        } catch (err) {
          await client.query('rollback')
          throw err
        } finally {
          client.release()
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
    transaction: (fn) => db.transaction((tx) => fn({ query: (s, p) => tx.query(s, p), exec: (s) => tx.exec(s) })),
    close: () => db.close(),
  }
}
