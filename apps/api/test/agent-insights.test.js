import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createDb, migrate, seed, IDS, DEV_AUTH } from '@pulse/db'
import { buildApp } from '../src/app.js'
import { totp } from '../src/auth/totp.js'
import { ensureLocalSiteKnowledge } from '../src/agent/knowledge.js'
import { customAnswers } from '../src/agent/insights.js'

// Website agent, step 7: what the admin sees about the agent, and what the admin can do.

const PULSE = IDS.businesses.pulse
let db
let app

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  app = buildApp({ db, inquiryBusinessId: PULSE, autoDeliver: false, agentRateLimit: { max: 1000, timeWindow: '1 minute' }, authRateLimit: { max: 1000, timeWindow: '1 minute' } })
  await app.ready()
  await ensureLocalSiteKnowledge(app.agentKnowledge, PULSE)
}, 60_000)
afterAll(async () => {
  await app?.close()
  await db?.close()
})

const login = async (email) => {
  let res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password: DEV_AUTH.password } })
  if (res.json().mfaRequired) {
    const challenge = res.cookies.find((c) => c.name === 'pulse_mfa').value
    res = await app.inject({ method: 'POST', url: '/api/auth/mfa', payload: { code: totp(DEV_AUTH.totpSecret) }, headers: { cookie: `pulse_mfa=${challenge}` } })
  }
  const cookie = `pulse_session=${res.cookies.find((c) => c.name === 'pulse_session').value}`
  const csrf = (await app.inject({ method: 'GET', url: '/api/auth/csrf', headers: { cookie } })).json().token
  return (method, url, payload) => app.inject({ method, url, payload, headers: { cookie, ...(method === 'GET' ? {} : { 'x-csrf-token': csrf }) } })
}

async function visitorChat(texts) {
  let chatId
  for (const text of texts) {
    const res = await app.inject({ method: 'POST', url: '/api/agent/messages', payload: { ...(chatId ? { chatId } : {}), messageId: crypto.randomUUID(), text } })
    chatId = res.json().chatId
  }
  return chatId
}

describe('GET /api/admin/agent/insights', () => {
  it('admins only', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/admin/agent/insights' })).statusCode).toBe(401)
    const sales = await login('sales@pulse.test')
    expect((await sales('GET', '/api/admin/agent/insights')).statusCode).toBe(403)
    expect((await sales('POST', `/api/admin/agent/requests/${crypto.randomUUID()}/retry`, {})).statusCode).toBe(403)
  })

  it('counts chats, answers, unanswered questions, requests and the answers used', async () => {
    await visitorChat(['How much is the AI receptionist?', 'Do you integrate with Salesforce?'])
    await visitorChat(['Do you integrate with Salesforce?', 'Which plan is right for me?', 'phone', '100'])
    await visitorChat(['book a demo', 'Sam Lee', 'sam@example.ca', 'skip', 'yes'])
    const admin = await login('admin@pulse.test')
    const d = (await admin('GET', '/api/admin/agent/insights?days=7')).json()
    expect(d.days).toBe(7)
    expect(d.chats).toEqual({ total: 3, withRequest: 1 })
    expect(d.replies).toMatchObject({ answered: 1, recommendations: 1, notAnswered: 2, advisorQuestions: 2 })
    expect(d.gaps[0]).toMatchObject({ question: 'do you integrate with salesforce?', count: 2 })
    expect(d.topics).toEqual(expect.arrayContaining([{ source: 'plan:ai_receptionist', title: 'AI Receptionist', count: 2 }]))
    expect(d.requests).toMatchObject({ demo: 1, person: 0, waiting: 1 })
    expect(d.aiCalls).toEqual({ total: 0, byDay: [] })
    expect(JSON.stringify(d)).not.toContain('sam@example.ca') // no contact details
  })

  it('an unknown period falls back to 30 days', async () => {
    const admin = await login('admin@pulse.test')
    expect((await admin('GET', '/api/admin/agent/insights?days=365')).json().days).toBe(30)
  })
})

describe('requests waiting for review', () => {
  it('are listed, and a retry sends them again and is logged', async () => {
    const chatId = await visitorChat(['talk to a person', 'Ana', '+1 416 555 0134', 'skip', 'yes'])
    const { rows: [row] } = await db.query(`update agent_outbox set status = 'review', attempts = 5, last_error = 'ECONNRESET' where chat_id = $1 returning id`, [chatId])
    const admin = await login('admin@pulse.test')
    const d = (await admin('GET', '/api/admin/agent/insights')).json()
    expect(d.review).toEqual([expect.objectContaining({ id: row.id, kind: 'handoff', attempts: 5, error: 'ECONNRESET' })])

    const res = await admin('POST', `/api/admin/agent/requests/${row.id}/retry`, {})
    expect(res.json()).toEqual({ id: row.id, status: 'pending' })
    await app.agentOutbox.deliverPending()
    const { rows } = await db.query('select status, lead_id from agent_outbox where id = $1', [row.id])
    expect(rows[0].status).toBe('delivered')
    expect(rows[0].lead_id).toBeTruthy()
    const logged = await db.query(`select actor_id from activity_log where action = 'agent.request_retried' and entity_id = $1`, [row.id])
    expect(logged.rows[0].actor_id).toBe(IDS.users.admin)
    expect((await admin('POST', `/api/admin/agent/requests/${row.id}/retry`, {})).statusCode).toBe(404) // not waiting any more
  })
})

describe('added answers', () => {
  it('come back from the knowledge endpoint ready to edit, and an approved one answers visitors', async () => {
    const admin = await login('admin@pulse.test')
    const long = `Yes. ${'Deskavo works with many kinds of service businesses. '.repeat(25)}`.trim()
    const made = await admin('POST', '/api/admin/agent/knowledge/drafts', {
      extra: [
        { question: 'Do you integrate with Salesforce?', answer: 'Not yet. Leads can be exported as a CSV file from the dashboard.', url: '/pricing' },
        { question: 'Do you work with realtors?', answer: long },
      ],
    })
    const k = (await admin('GET', '/api/admin/agent/knowledge')).json()
    expect(k.draft.answers).toEqual([
      { question: 'Do you integrate with Salesforce?', answer: 'Not yet. Leads can be exported as a CSV file from the dashboard.', url: '/pricing' },
      { question: 'Do you work with realtors?', answer: long, url: null },
    ])
    await admin('POST', `/api/admin/agent/knowledge/${made.json().version}/publish`, {})
    const res = await app.inject({ method: 'POST', url: '/api/agent/messages', payload: { messageId: crypto.randomUUID(), text: 'Do you integrate with Salesforce?' } })
    expect(res.json().reply.text).toMatch(/^Not yet\. Leads can be exported/)
  })

  it('customAnswers puts split parts back together in order', () => {
    const items = [
      { source: 'custom:2', locale: 'en', part: 0, title: 'B?', body: 'B? Two.', url: null },
      { source: 'custom:1', locale: 'en', part: 1, title: 'A?', body: 'second.', url: '/x' },
      { source: 'custom:1', locale: 'en', part: 0, title: 'A?', body: 'A? First', url: '/x' },
      { source: 'faq:1', locale: 'en', part: 0, title: 'F?', body: 'F? site', url: null },
    ]
    expect(customAnswers(items)).toEqual([
      { question: 'A?', answer: 'First second.', url: '/x' },
      { question: 'B?', answer: 'Two.', url: null },
    ])
  })
})
