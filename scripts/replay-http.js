// Runs scripted requests through the first (JavaScript) server, on its own in-memory sample database, so
// apps/server/tests/test_same_as_before.py can compare the Python server's answers with them.
//   stdin: [step]; stdout: [result]. The steps are explained in that test.
import { createDb, migrate, seed, IDS, DEV_AUTH } from '@pulse/db'
import { buildApp } from '../apps/api/src/app.js'
import { authProviderFromEnv } from '../apps/api/src/auth/providers.js'
import { LINK_HOURS, createPasswordLinks } from '../apps/api/src/auth/passwords.js'
import { createAccountMailer } from '../apps/api/src/auth/accountEmails.js'
import { totp } from '../apps/api/src/auth/totp.js'
import { createBrokenChatProvider, createFaqChatProvider } from '../apps/api/src/chat.js'
import { SIGNATURE_HEADER, ATTEMPT_HEADER, signEvent } from '../apps/voice/src/signing.js'

const SECRET = 'replay-secret-0123456789abcdef'
const chunks = []
for await (const c of process.stdin) chunks.push(c)
const steps = JSON.parse(Buffer.concat(chunks).toString('utf8'))

let offset = 0
let broken = false
const started = Date.now() // stands still between the steps, so lengths of time come out the same
const now = () => started + offset
const mails = []
const alerts = []
const db = await createDb({ url: '' })
await migrate(db)
await seed(db)
const links = createPasswordLinks({ db, now })
const accountMailer = createAccountMailer({
  db, links, appUrl: 'http://localhost:5173', hours: LINK_HOURS, sender: { name: 'smtp', send: async (m) => void mails.push(m) },
})
const many = { max: 10_000, timeWindow: '1 minute' }
const faq = createFaqChatProvider()
const down = createBrokenChatProvider()
const app = buildApp({
  db, now, accountMailer, passwordLinks: links, autoDeliver: false, inquiryBusinessId: IDS.businesses.pulse,
  authProvider: authProviderFromEnv({}, () => {}, { db, sendReset: accountMailer.reset }),
  authRateLimit: many, inquiryRateLimit: many, chatRateLimit: many, agentRateLimit: many, voiceSecret: SECRET,
  chatProvider: { name: 'faq', answer: (q) => (broken ? down : faq).answer(q) },
  notificationSender: { name: 'test', send: async (m) => void alerts.push([m.to, m.kind, m.businessName, m.leadRef]) },
})
await app.ready()

const saved = {}
const people = {}
const look = (path) => path.split('.').reduce((v, k) => v?.[k], saved)
const value = (name) => (name === 'totp' ? totp(DEV_AUTH.totpSecret, now()) : name.startsWith('totp:') ? totp(look(name.slice(5)), now()) : look(name))
function fill(v) {
  if (typeof v === 'string') {
    const whole = /^\{\{([^}]+)\}\}$/.exec(v)
    return whole ? value(whole[1]) : v.replace(/\{\{([^}]+)\}\}/g, (_, n) => value(n))
  }
  if (Array.isArray(v)) return v.map(fill)
  return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)])) : v
}

async function http({ as, method, url, body, headers = {}, raw }) {
  const me = (people[as ?? 'visitor'] ??= { cookies: {}, csrf: null })
  const h = { ...headers, cookie: Object.entries(me.cookies).map(([k, v]) => `${k}=${v}`).join('; ') }
  if (me.csrf && method !== 'GET' && !('x-csrf-token' in headers)) h['x-csrf-token'] = me.csrf
  if (body !== undefined || raw !== undefined) h['content-type'] ??= 'application/json'
  const res = await app.inject({ method, url, headers: h, payload: raw ?? (body === undefined ? undefined : JSON.stringify(body)) })
  for (const c of res.cookies) {
    if (c.value) me.cookies[c.name] = c.value
    else delete me.cookies[c.name]
  }
  let json
  try {
    json = JSON.parse(res.body)
  } catch {
    // not JSON
  }
  if (url === '/api/auth/csrf' && json?.token) me.csrf = json.token
  return { status: res.statusCode, headers: res.headers, body: json ?? res.body }
}

const out = []
for (const raw of steps) {
  const s = fill(raw)
  let result
  if (s.sql) result = { body: (await db.query(s.sql, s.params ?? [])).rows }
  else if (s.tick) offset += s.tick * 1000
  else if ('broken' in s) broken = s.broken
  else if (s.mail) {
    const m = mails.at(-1)
    result = { body: m && { to: m.to, subject: m.subject, text: m.text.replace(/token=\S+/g, ''), count: mails.length, token: decodeURIComponent(/token=([^"&\s]+)/.exec(m.text)[1]) } }
  } else if (s.deliver) {
    await app.notifier.deliverPending()
    result = { body: alerts.splice(0).sort() }
  } else if (s.event) {
    const text = JSON.stringify(s.event)
    const h = { [SIGNATURE_HEADER]: signEvent(s.secret ?? SECRET, text, { now: now() }), [ATTEMPT_HEADER]: String(s.attempt ?? 1) }
    result = await http({ method: 'POST', url: '/api/voice/events', raw: text, headers: h })
    await new Promise((r) => setTimeout(r, 20)) // what follows the answer
  } else result = await http(s)
  if (raw.save) saved[raw.save] = result.body
  out.push(result ?? {})
}
await app.close()
await db.close()
process.stdout.write(JSON.stringify(out), () => process.exit(0))
