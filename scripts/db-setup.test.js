import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { connectWithRetry, createDb, poolConfig } from '@pulse/db'
import net from 'node:net'
import pg from 'pg'
import { setupDatabase } from './db-setup.js'
import { buildApp } from '../apps/api/src/app.js'
import { createLocalAuthProvider } from '../apps/api/src/auth/providers.js'
import { createPasswordLinks } from '../apps/api/src/auth/passwords.js'

const ADMIN = { email: 'First.Admin@example.test', name: 'First Admin' }

describe('first-time database setup', () => {
  let db
  beforeAll(async () => { db = await createDb({ url: '' }) }, 60_000)
  afterAll(() => db?.close())

  it('stops, changing nothing, when the database holds something else', async () => {
    await db.exec('create table their_orders (id int)')
    await expect(setupDatabase(db, ADMIN)).rejects.toThrow(/already used.*their_orders/)
    const { rows } = await db.query(`select tablename from pg_tables where schemaname = 'public'`)
    expect(rows).toEqual([{ tablename: 'their_orders' }])
    await db.exec('drop table their_orders')
  })

  it('makes Deskavo and one admin, who chooses a password and must set up the 6-digit code', async () => {
    await expect(setupDatabase(db, { email: 'nope', name: 'x' })).rejects.toThrow(/--email/)
    const first = await setupDatabase(db, ADMIN)
    const { rows: users } = await db.query('select email, role, mfa_enabled from users')
    expect(users).toEqual([{ email: 'first.admin@example.test', role: 'admin', mfa_enabled: false }])
    expect((await db.query('select id from businesses')).rows).toEqual([{ id: first.businessId }])
    expect((await db.query('select count(*)::int as n from leads')).rows[0].n).toBe(0)

    const second = await setupDatabase(db, ADMIN) // again: a new link, the old one stops working
    expect(second.applied).toEqual([])
    const passwordLinks = createPasswordLinks({ db })
    expect(await passwordLinks.find(first.token)).toBeNull()
    await expect(setupDatabase(db, { ...ADMIN, email: 'other@example.test' })).rejects.toThrow(/another admin/)

    const app = buildApp({ db, inquiryBusinessId: first.businessId, passwordLinks, authProvider: createLocalAuthProvider({ db }) })
    try {
      const headers = { 'x-requested-with': 'fetch', origin: 'http://localhost', host: 'localhost' }
      await passwordLinks.use(second.token, 'a long test passphrase')
      const demo = await app.inject({ method: 'POST', url: '/api/auth/login', headers, payload: { email: ADMIN.email, password: 'demo' } })
      expect(demo.statusCode).toBeGreaterThanOrEqual(400)
      const own = await app.inject({ method: 'POST', url: '/api/auth/login', headers, payload: { email: ADMIN.email, password: 'a long test passphrase' } })
      expect(own.statusCode).toBe(200)
      expect(own.body).toMatch(/setup/i)
    } finally {
      await app.close()
    }
    expect((await setupDatabase(db, ADMIN)).token).toBeNull()
  }, 60_000)

  it('closes every table to Supabase’s public Data API', async () => {
    const { rows } = await db.query(`select tablename from pg_tables where schemaname = 'public' and not rowsecurity`)
    expect(rows).toEqual([])
  })
})

describe('the hosted database connection', () => {
  it('always checks the certificate, whatever the URL says', () => {
    const c = poolConfig('postgresql://postgres.ref:p%40ss@db.example.test:5432/postgres?sslmode=disable')
    expect(c.ssl).toEqual({ rejectUnauthorized: true })
    expect(c.connectionString).toBe('postgresql://postgres.ref:p%40ss@db.example.test:5432/postgres')
    expect(poolConfig('postgresql://u:p@localhost:5432/x').ssl).toBe(false)
  })

  it('reads dates and counts the way the local database does', () => {
    const { types } = poolConfig('postgresql://u:p@localhost/x', {}, pg.types)
    expect(types.getTypeParser(1082, 'text')('2026-12-24').toISOString()).toBe('2026-12-24T00:00:00.000Z')
    expect(types.getTypeParser(20, 'text')('5')).toBe(5)
    expect(types.getTypeParser(16, 'text')('t')).toBe(true)
  })

  it('survives the network dropping in the middle of a query or a transaction', async () => {
    // A stand-in server: accepts every sign-in, answers "begin", and cuts the line on anything else.
    const message = (type, body) => {
      const head = Buffer.alloc(5)
      head.write(type)
      head.writeInt32BE(body.length + 4, 1)
      return Buffer.concat([head, body])
    }
    const ready = message('Z', Buffer.from('I'))
    const server = net.createServer((socket) => {
      let signedIn = false
      socket.on('error', () => {})
      socket.on('data', (data) => {
        if (!signedIn) {
          signedIn = true
          socket.write(Buffer.concat([message('R', Buffer.alloc(4)), ready]))
        } else if (data.toString().includes('begin')) socket.write(Buffer.concat([message('C', Buffer.from('BEGIN\0')), ready]))
        else socket.resetAndDestroy()
      })
    })
    await new Promise((r) => server.listen(0, '127.0.0.1', r))
    const stopped = []
    const onStop = (err) => stopped.push(err)
    process.prependListener('uncaughtException', onStop)
    const db = await createDb({ url: `postgresql://u:p@127.0.0.1:${server.address().port}/x` })
    try {
      await expect(db.query('select 1')).rejects.toThrow()
      await expect(db.transaction((tx) => tx.query('select 1'))).rejects.toThrow()
      await new Promise((r) => setTimeout(r, 100))
      expect(stopped).toEqual([])
    } finally {
      process.removeListener('uncaughtException', onStop)
      await db.close()
      server.close()
    }
  })

  it('tries again when the network drops a new connection, but not when the password is wrong', async () => {
    let tries = 0
    const flaky = async () => { if (++tries < 3) throw Object.assign(new Error('reset'), { code: 'ECONNRESET' }); return 'client' }
    const sleep = async () => {}
    expect(await connectWithRetry(flaky, { sleep })).toBe('client')
    let slow = 0
    await connectWithRetry(async () => { if (++slow < 2) throw new Error('Connection terminated due to connection timeout') }, { sleep })
    expect(slow).toBe(2)
    let refused = 0
    await expect(connectWithRetry(async () => { refused++; throw Object.assign(new Error('password'), { code: '28P01' }) }, { sleep })).rejects.toThrow('password')
    expect(refused).toBe(1)
  })
})
