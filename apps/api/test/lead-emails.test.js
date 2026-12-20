import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createDb, migrate, seed, IDS } from '@pulse/db'
import { buildApp } from '../src/app.js'
import { createKnowledge, deskavoKnowledgeItems } from '../src/agent/knowledge.js'
import { LocalEmbeddings } from '../src/agent/models.js'
import { createSiteAgent } from '../src/agent/agent.js'
import { createAgentOutbox } from '../src/agent/outbox.js'
import { MAX_ATTEMPTS, createLeadMailer, createPreviewSender, leadEmail, leadMailSenderFromEnv } from '../src/leadEmails.js'

// Part 7: each new booking's details by email to one address (LEAD_ALERT_EMAIL). No network: the
// sender is a fake that records what it would send.

const PULSE = IDS.businesses.pulse
const TO = 'owner@example.test'
let db
let knowledge
// From the real time: a new email's first try is stamped with the database's now().
let clock = Date.now() + 60_000

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  knowledge = createKnowledge({ db, embeddings: new LocalEmbeddings() })
  const { version } = await knowledge.draft({ businessId: PULSE, items: deskavoKnowledgeItems() })
  await knowledge.publish({ businessId: PULSE, version })
}, 60_000)
afterAll(() => db?.close())

function fakeSender(fail = () => false) {
  const sent = []
  return {
    name: 'fake',
    sent,
    async send(mail) {
      if (fail(sent.length)) throw Object.assign(new Error('smtp down'), { responseCode: 421 })
      sent.push(mail)
    },
  }
}

async function bookInChat(mailer, texts) {
  const outbox = createAgentOutbox({ db, leadMailer: mailer })
  const agent = createSiteAgent({ db, knowledge, models: { chat: null }, businessId: PULSE })
  const chatId = await agent.startChat()
  for (const text of texts) await agent.reply({ chatId, messageId: crypto.randomUUID(), text })
  await outbox.deliverPending()
  const { rows } = await db.query('select lead_id from agent_outbox where chat_id = $1', [chatId])
  return rows[0].lead_id
}

describe('the email', () => {
  const lead = { id: 'abc', ref: 'PL-001234', contact_name: 'Sam <b>Lee</b>', contact_email: 'sam@example.ca', contact_phone: null, request: 'Asked for an appointment.\nPreferred time: Tuesday', next_action: 'Confirm the appointment time', due_date: '2026-12-16', business_name: 'Deskavo' }

  it('has the kind, name and reference in the subject, every detail in the text, and a link to the lead', () => {
    const mail = leadEmail(lead, 'appointment', { dashboardUrl: 'https://app.example.test/' })
    expect(mail.subject).toBe('Appointment request: Sam <b>Lee</b> (PL-001234)')
    expect(mail.text).toContain('Email: sam@example.ca')
    expect(mail.text).toContain('Preferred time: Tuesday')
    expect(mail.text).not.toContain('Phone:')
    expect(mail.text).toMatch(/^Appointment request for Deskavo\./)
    expect(mail.text).toContain('Open the lead: https://app.example.test/admin/leads/abc')
  })

  it('escapes the visitor’s text in the HTML, and keeps the subject on one line', () => {
    const mail = leadEmail({ ...lead, contact_name: 'Eve\r\nBcc: x@example.test' }, 'demo_request')
    expect(mail.subject).toBe('Demo request: Eve Bcc: x@example.test (PL-001234)')
    expect(leadEmail(lead, 'demo_request').html).toContain('Sam &lt;b&gt;Lee&lt;/b&gt;')
  })
})

describe('sending', () => {
  it('an appointment booked in the chat is emailed once, with its details, to the one address', async () => {
    const sender = fakeSender()
    const mailer = createLeadMailer({ db, sender, to: TO })
    const leadId = await bookInChat(mailer, ['I would like to book an appointment', 'Sam Lee', 'sam@example.ca', 'Friday morning', 'Lee Plumbing', 'yes'])
    expect(await mailer.deliverPending()).toBe(1)
    expect(sender.sent).toHaveLength(1)
    expect(sender.sent[0]).toMatchObject({ to: TO, subject: expect.stringMatching(/^Appointment request: Sam Lee \(PL-\d+\)$/) })
    expect(sender.sent[0].text).toMatch(/Preferred time: Friday morning/)
    expect(sender.sent[0].text).toContain(`/admin/leads/${leadId}`)
    expect(await mailer.deliverPending()).toBe(0) // never twice
    const { rows } = await db.query('select status, attempts from lead_emails where lead_id = $1', [leadId])
    expect(rows).toEqual([{ status: 'sent', attempts: 1 }])
  })

  it('a demo request from the landing page form is emailed too', async () => {
    const sender = fakeSender()
    const mailer = createLeadMailer({ db, sender, to: TO })
    const app = buildApp({ db, inquiryBusinessId: PULSE, autoDeliver: false, leadMailer: mailer, inquiryRateLimit: { max: 1000, timeWindow: '1 minute' } })
    await app.ready()
    const res = await app.inject({
      method: 'POST',
      url: '/api/inquiries',
      headers: { 'content-type': 'application/json' },
      payload: { name: 'Ada Fern', email: 'ada@example.test', request: 'Please show me the receptionist.', consent: true, website: '', idempotencyKey: crypto.randomUUID() },
    })
    expect(res.statusCode).toBe(201)
    await mailer.deliverPending()
    expect(sender.sent.map((m) => m.subject)).toEqual([`Demo request (website form): Ada Fern (${res.json().reference})`])
    await app.close()
  })

  it('a failure is retried later; after the last attempt it stops, with an error in the activity log', async () => {
    const sender = fakeSender(() => true)
    const mailer = createLeadMailer({ db, sender, to: TO, now: () => clock })
    const leadId = await bookInChat(mailer, ['book a demo', 'Kim', 'kim@example.ca', 'skip', 'yes'])
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await mailer.deliverPending()
      clock += 60 * 60_000
    }
    const { rows } = await db.query('select status, attempts, last_error from lead_emails where lead_id = $1', [leadId])
    expect(rows).toEqual([{ status: 'failed', attempts: MAX_ATTEMPTS, last_error: '421' }])
    const log = await db.query(`select details from activity_log where action = 'lead_email.failed' and entity_id = $1`, [leadId])
    expect(log.rows[0].details).toMatchObject({ kind: 'demo_request', attempts: MAX_ATTEMPTS, error: '421' })
    expect(JSON.stringify(log.rows)).not.toContain('kim@example.ca')
  })

  it('no address, no mailer: nothing is queued', async () => {
    expect(createLeadMailer({ db, sender: fakeSender(), to: '' })).toBeNull()
  })
})

describe('senders', () => {
  it('Gmail (SMTP) when SMTP_USER and SMTP_PASS are set; the local preview otherwise; none in production', () => {
    expect(leadMailSenderFromEnv({ SMTP_USER: 'me@gmail.test', SMTP_PASS: 'abcd efgh ijkl mnop' }, { previewDir: 'x' }).name).toBe('smtp')
    expect(leadMailSenderFromEnv({}, { previewDir: 'x' }).name).toBe('preview')
    expect(leadMailSenderFromEnv({ NODE_ENV: 'production' }, { previewDir: 'x' })).toBeNull()
  })

  it('the preview saves each email as an .eml file to open', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'lead-mail-'))
    try {
      await createPreviewSender({ dir }).send({ to: TO, subject: 'Demo request: Sam (PL-1)', text: 'Hello', html: '<p>Hello</p>' })
      const [file] = await readdir(dir)
      expect(file).toMatch(/\.eml$/)
      const eml = await readFile(path.join(dir, file), 'utf8')
      expect(eml).toContain(`To: ${TO}`)
      expect(eml).toContain('Subject: Demo request: Sam (PL-1)')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
