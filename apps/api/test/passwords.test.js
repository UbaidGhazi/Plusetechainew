import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createDb, migrate, seed, IDS, DEV_AUTH } from '@pulse/db'
import { buildApp } from '../src/app.js'
import { totp } from '../src/auth/totp.js'
import { LINK_HOURS, checkPassword, createPasswordLinks, hashPassword } from '../src/auth/passwords.js'
import { createAccountMailer } from '../src/auth/accountEmails.js'
import { createDevAuthProvider, createLocalAuthProvider } from '../src/auth/providers.js'

// Our own passwords: an invitation email with a one-time link, the person sets their password and
// signs in with it; resets work the same way. Fake email sender: nothing leaves the machine.

let db
let app
const sent = []
const linkIn = (mail) => new URL(mail.text.match(/https?:\/\/\S+/)[0]).searchParams.get('token')

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  const passwordLinks = createPasswordLinks({ db })
  const accountMailer = createAccountMailer({
    db,
    links: passwordLinks,
    sender: { name: 'smtp', send: async (m) => sent.push(m) },
    appUrl: 'http://app.test',
    hours: LINK_HOURS,
  })
  // Admins sign in with the dev provider's demo password and code; everyone else as in production.
  const local = createLocalAuthProvider({ db, sendReset: accountMailer.reset })
  const dev = createDevAuthProvider()
  const authProvider = {
    ...local,
    async verifyPassword(email, password) {
      return email.startsWith('admin@') ? dev.verifyPassword(email, password) : local.verifyPassword(email, password)
    },
    verifyMfa: dev.verifyMfa,
  }
  app = buildApp({ db, autoDeliver: false, authProvider, accountMailer, passwordLinks, authRateLimit: { max: 1000, timeWindow: '1 minute' } })
  await app.ready()
}, 60_000)
afterAll(async () => {
  await app?.close()
  await db?.close()
})

async function adminHeaders() {
  let res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'admin@pulse.test', password: DEV_AUTH.password } })
  if (res.json().mfaRequired) {
    const challenge = res.cookies.find((c) => c.name === 'pulse_mfa').value
    res = await app.inject({ method: 'POST', url: '/api/auth/mfa', payload: { code: totp(DEV_AUTH.totpSecret) }, headers: { cookie: `pulse_mfa=${challenge}` } })
  }
  const cookie = `pulse_session=${res.cookies.find((c) => c.name === 'pulse_session').value}`
  const csrf = (await app.inject({ method: 'GET', url: '/api/auth/csrf', headers: { cookie } })).json().token
  return { cookie, 'x-csrf-token': csrf }
}
const login = (email, password) => app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } })

describe('password hashes', () => {
  it('checks the right password and refuses others', async () => {
    const h = await hashPassword('correct horse battery')
    expect(h).toMatch(/^scrypt\$16384\$/)
    expect(await checkPassword('correct horse battery', h)).toBe(true)
    expect(await checkPassword('correct horse batterz', h)).toBe(false)
    expect(await checkPassword('x', 'not-a-hash')).toBe(false)
  })
})

describe('inviting an owner', () => {
  let token
  const OWNER = 'new.owner@xirak.test'

  it('creating the account sends an invitation with a one-time link; no password in the email', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/admin/users', headers: await adminHeaders(), payload: { name: 'Sara Khan', email: OWNER, role: 'owner', tenantId: IDS.tenants.harbour } })
    expect(res.statusCode).toBe(201)
    expect(res.json()).toMatchObject({ inviteSent: true, invite: 'sent', passwordSet: false })
    const mail = sent.at(-1)
    expect(mail.to).toBe(OWNER)
    expect(mail.subject).toMatch(/Your Deskavo account/)
    expect(mail.text).toMatch(/http:\/\/app\.test\/set-password\?token=/)
    token = linkIn(mail)
    const { rows } = await db.query(`select token_hash from password_tokens where purpose = 'invite'`)
    expect(rows.some((r) => r.token_hash === token)).toBe(false) // only the hash is stored
  })

  it('cannot sign in before setting a password; the demo password does not work', async () => {
    expect((await login(OWNER, DEV_AUTH.password)).statusCode).toBe(401)
  })

  it('the link sets the password once; then the owner signs in with it', async () => {
    const page = await app.inject({ method: 'GET', url: `/api/auth/password?token=${token}` })
    expect(page.json()).toMatchObject({ purpose: 'invite', name: 'Sara Khan', email: OWNER })
    expect((await app.inject({ method: 'POST', url: '/api/auth/password', payload: { token, password: 'short' } })).statusCode).toBe(422)
    expect((await app.inject({ method: 'POST', url: '/api/auth/password', payload: { token, password: 'Harbour-2026-sunrise' } })).statusCode).toBe(204)
    expect((await app.inject({ method: 'POST', url: '/api/auth/password', payload: { token, password: 'Another-2026-try' } })).statusCode).toBe(404)
    expect((await app.inject({ method: 'GET', url: `/api/auth/password?token=${token}` })).statusCode).toBe(404)

    expect((await login(OWNER, 'wrong-password-123')).statusCode).toBe(401)
    const ok = await login(OWNER, 'Harbour-2026-sunrise')
    expect(ok.statusCode).toBe(200)
    expect(ok.cookies.some((c) => c.name === 'pulse_session')).toBe(true)
  })

  it('sending the invitation again makes a new link and the old one stops working', async () => {
    const { rows: [u] } = await db.query(`insert into users (email, name, role, tenant_id) values ('late@xirak.test', 'Late Owner', 'owner', $1) returning id`, [IDS.tenants.harbour])
    const admin = await adminHeaders()
    await app.inject({ method: 'POST', url: `/api/admin/users/${u.id}/invite`, headers: admin })
    const first = linkIn(sent.at(-1))
    const again = await app.inject({ method: 'POST', url: `/api/admin/users/${u.id}/invite`, headers: admin })
    expect(again.json()).toEqual({ inviteSent: true, invite: 'sent' })
    const second = linkIn(sent.at(-1))
    expect(second).not.toBe(first)
    expect((await app.inject({ method: 'GET', url: `/api/auth/password?token=${first}` })).statusCode).toBe(404)
    expect((await app.inject({ method: 'GET', url: `/api/auth/password?token=${second}` })).statusCode).toBe(200)
    const { rows: log } = await db.query(`select details from activity_log where action = 'user.invite_sent' and entity_id = $1`, [u.id])
    expect(log).toHaveLength(2)
  })
})

describe('email not set up', () => {
  it('says the invitation was only saved as a preview, not emailed', async () => {
    const { sendInvite } = await import('../src/auth/invite.js')
    const { rows: [u] } = await db.query(`insert into users (email, name, role, tenant_id) values ('preview@xirak.test', 'Preview Owner', 'owner', $1) returning id`, [IDS.tenants.harbour])
    const previewApp = { accountMailer: createAccountMailer({ db, links: createPasswordLinks({ db }), sender: { name: 'preview', send: async () => {} }, hours: LINK_HOURS }) }
    expect(await sendInvite(previewApp, u.id)).toBe('preview')
    expect(await sendInvite({ accountMailer: null }, u.id)).toBe('not_sent')
  })
})

describe('forgot password', () => {
  it('emails a reset link to a known address, says the same for an unknown one', async () => {
    const before = sent.length
    expect((await app.inject({ method: 'POST', url: '/api/auth/reset', payload: { email: 'nobody@nowhere.test' } })).statusCode).toBe(202)
    expect((await app.inject({ method: 'POST', url: '/api/auth/reset', payload: { email: 'new.owner@xirak.test' } })).statusCode).toBe(202)
    await new Promise((r) => setTimeout(r, 50)) // sent without making the visitor wait
    expect(sent.length).toBe(before + 1)
    const mail = sent.at(-1)
    expect(mail.subject).toBe('Reset your Deskavo password')
    const token = linkIn(mail)
    expect((await app.inject({ method: 'POST', url: '/api/auth/password', payload: { token, password: 'Brand-new-2027-pass' } })).statusCode).toBe(204)
    expect((await login('new.owner@xirak.test', 'Harbour-2026-sunrise')).statusCode).toBe(401)
    expect((await login('new.owner@xirak.test', 'Brand-new-2027-pass')).statusCode).toBe(200)
  })
})

describe('local sign-in provider', () => {
  it('uses each person’s own authenticator secret', async () => {
    const p = createLocalAuthProvider({ db })
    const setup = await p.startMfaSetup({ email: 'new.owner@xirak.test' })
    expect(setup.secret).not.toBe(DEV_AUTH.totpSecret)
    expect(await p.confirmMfaSetup(setup.state, '000000')).toBe(false)
    expect(await p.confirmMfaSetup(setup.state, totp(setup.secret))).toBe(true)
    expect(await p.verifyMfa({ email: 'new.owner@xirak.test' }, totp(setup.secret))).toBe(true)
    expect(await p.verifyMfa({ email: 'new.owner@xirak.test' }, totp(DEV_AUTH.totpSecret))).toBe(false)
  })

  it('the demo password works only for people without their own, and only in local development', async () => {
    const dev = createLocalAuthProvider({ db, devFallback: true })
    const prod = createLocalAuthProvider({ db })
    expect(await dev.verifyPassword('both@harbour.test', DEV_AUTH.password)).not.toBeNull()
    expect(await prod.verifyPassword('both@harbour.test', DEV_AUTH.password)).toBeNull()
    expect(await dev.verifyPassword('new.owner@xirak.test', DEV_AUTH.password)).toBeNull() // has a password now
  })
})
