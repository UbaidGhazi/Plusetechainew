import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { createDb, migrate, seed, IDS, DEV_AUTH } from '@pulse/db'
import { VOICE_PROMPTS, voiceResponseSchema, cycleFor, todayIn } from '@pulse/shared'
import { createVoiceSimulator, signEvent, SIGNATURE_HEADER } from '@pulse/voice'
import { buildApp } from '../src/app.js'
import { createBrokenChatProvider } from '../src/chat.js'
import { totp } from '../src/auth/totp.js'
import { usageRows } from '../src/usage.js'

// Section 9 "done when", in simulation: every test on handoff page 5.
//   separation of Business A and B, ambiguous selection, 80/100 boundaries, duplicates and
//   concurrency, provider outage, cycle reset, approval and rollback (channel off keeps leads).
// Plus signed events, reconciliation and the per-call time limit.

const SECRET = 'voice-test-secret-0123456789abcdef'
const NUMBER = '+1 555 010 0100' // shared by Harbour Business A (press 1) and B (press 2)
const B = IDS.businesses
const U = IDS.users
const TZ = 'America/Toronto'

let db
let app
let clock = Date.now()
const sent = [] // what the notification sender was asked to send
let sim

const buildVoiceApp = (extra = {}) =>
  buildApp({
    db,
    autoDeliver: false,
    now: () => clock,
    voiceSecret: SECRET,
    authRateLimit: { max: 1000, timeWindow: '1 minute' },
    notificationSender: { name: 'test', send: async (m) => void sent.push(m) },
    ...extra,
  })

const simulatorFor = (target) =>
  createVoiceSimulator({
    secret: SECRET,
    now: () => clock,
    deliver: async (body, headers) => {
      const res = await target.inject({ method: 'POST', url: '/api/voice/events', payload: body, headers })
      const json = res.json()
      if (res.statusCode === 200) voiceResponseSchema.parse(json) // every answer has the agreed shape; there is no "record" action
      return { status: res.statusCode, json }
    },
  })

beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  // Business B gets its own FAQ answers, so separation is visible.
  const { rows } = await db.query(
    `insert into faq_sets (business_id, version, approver_name) values ($1, 2, 'Harbour office manager') returning id`,
    [B.harbourB],
  )
  await db.query(
    `insert into faqs (faq_set_id, position, question, answer) values
       ($1, 1, 'What are your hours?', 'Business B is open Tuesday to Saturday, 10 am to 6 pm.'),
       ($1, 2, 'Do you offer parking?', 'Business B has free parking behind the building.')`,
    [rows[0].id],
  )
  app = buildVoiceApp()
  await app.ready()
  sim = simulatorFor(app)
}, 60_000)
afterAll(async () => {
  await app?.close()
  await db?.close()
})

const one = async (sql, params) => (await db.query(sql, params)).rows[0]
const count = async (sql, params) => Number((await one(sql, params)).n)
const tick = (seconds) => {
  clock += seconds * 1000
}

/** Sets a business's voice minutes this cycle and clears its usage alerts. */
async function setUsed(businessId, minutes) {
  const cycle = cycleFor(todayIn(TZ, new Date(clock)), 1)
  await db.query(
    `delete from usage_events where business_id = $1 and kind = 'voice_minutes'
       and (occurred_at at time zone $2)::date between $3 and $4`,
    [businessId, TZ, cycle.start, cycle.end],
  )
  await db.query(`delete from activity_log where business_id = $1 and action in ('usage.warning', 'usage.cap_reached')`, [businessId])
  if (minutes > 0) {
    await db.query(
      `insert into usage_events (business_id, channel_kind, kind, quantity, occurred_at, provider_event_id)
       values ($1, 'voice', 'voice_minutes', $2, $3, $4)`,
      [businessId, minutes, new Date(clock - 60_000).toISOString(), `test-set-${businessId}-${clock}`],
    )
  }
}
const usedNow = async (businessId) => (await usageRows(db, { businessIds: [businessId], now: new Date(clock) }))[0].voiceMinutesUsed
const alerts = (businessId, action) => count(`select count(*) as n from activity_log where business_id = $1 and action = $2`, [businessId, action])

/** A call that picks a business and leaves a callback request. */
async function callback(digit, { question, name = 'Sam Example', phone = '555 010 9999', reason = 'Wants to book a visit.' } = {}) {
  const call = await sim.call(NUMBER)
  await call.press(digit)
  if (question) await call.say(question)
  await call.say('callback please')
  await call.say(name)
  await call.say(phone)
  tick(30)
  await call.say(reason)
  await call.event('call.ended')
  return call
}

beforeEach(async () => {
  // A test that failed halfway must not leave a live session holding minutes for the next one.
  await db.query('update voice_calls set ai_ended_at = ai_started_at, ai_seconds = 0 where ai_started_at is not null and ai_ended_at is null')
  await setUsed(B.harbourA, 10)
  await setUsed(B.harbourB, 10)
  sent.length = 0
})

describe('menu: business A, business B, unclear selection', () => {
  it('opens with a plain menu naming both businesses; nothing is billed before a choice', async () => {
    const call = await sim.call(NUMBER)
    expect(call.heard).toEqual([VOICE_PROMPTS.menu(['Harbour Business A', 'Harbour Business B'])])
    expect(call.heard[0]).toMatch(/AI receptionist/)
    expect(call.aiSecondsLeft).toBeNull()
    tick(20)
    await call.hangUp()
    expect(await usedNow(B.harbourA)).toBe(10)
    expect(await usedNow(B.harbourB)).toBe(10)
  })

  it('ambiguous selection: asks once more, then ends without collecting or sending anything', async () => {
    const leadsBefore = await count(`select count(*) as n from leads where business_id = any($1::uuid[])`, [[B.harbourA, B.harbourB]])
    const notesBefore = await count('select count(*) as n from notifications')
    const call = await sim.call(NUMBER)
    await call.press('9')
    expect(call.heard.at(-1)).toBe(VOICE_PROMPTS.menuRetry(['Harbour Business A', 'Harbour Business B']))
    expect(call.ended).toBe(false)
    await call.say('umm, not sure')
    expect(call.heard.at(-1)).toBe(VOICE_PROMPTS.menuUnclear())
    expect(call.actions.at(-1)).toEqual({ type: 'hangup' })
    expect(call.heard.join(' ')).not.toMatch(/name|number/i)
    await call.event('call.ended')

    const row = await one('select business_id, capture, outcome, ai_started_at from voice_calls where id = $1', [call.callId])
    expect(row).toMatchObject({ business_id: null, capture: {}, outcome: 'unclear', ai_started_at: null })
    expect(await count(`select count(*) as n from leads where business_id = any($1::uuid[])`, [[B.harbourA, B.harbourB]])).toBe(leadsBefore)
    expect(await count('select count(*) as n from notifications')).toBe(notesBefore)
    expect(sent).toEqual([])
    expect(await usedNow(B.harbourA)).toBe(10)
    expect(await usedNow(B.harbourB)).toBe(10)
  })

  it('accepts the choice said aloud', async () => {
    const call = await sim.call(NUMBER)
    await call.say('two')
    expect(call.heard.at(-1)).toMatch(/AI receptionist for Harbour Business B/)
    await call.hangUp()
  })
})

describe('separation: each business gets only its own FAQs, callback messages and usage', () => {
  it('answers from the selected business’s FAQs and hours only', async () => {
    const a = await sim.call(NUMBER)
    await a.press('1')
    expect(a.heard.at(-1)).toContain('Our hours are Monday to Friday, 9 am to 5 pm.')
    await a.say('What are your hours?')
    expect(a.heard).toContain('We are open Monday to Friday, 9 am to 5 pm.')
    await a.say('Do you offer parking?') // only B has this answer
    expect(a.heard.slice(1).join(' ')).not.toMatch(/Business B|parking behind/) // the menu line names both
    await a.hangUp()

    const b = await sim.call(NUMBER)
    await b.press('2')
    await b.say('What are your hours?')
    expect(b.heard).toContain('Business B is open Tuesday to Saturday, 10 am to 6 pm.')
    expect(b.heard).not.toContain('We are open Monday to Friday, 9 am to 5 pm.')
    await b.hangUp()
  })

  it('sends the callback request only to the selected business: lead, staff alerts and inbox', async () => {
    await callback('1', { name: 'Avery Caller', reason: 'Question about an appointment.' })
    const lead = await one(`select * from leads where contact_name = 'Avery Caller'`)
    expect(lead).toMatchObject({ business_id: B.harbourA, channel: 'phone', contact_phone: '5550109999', request: 'Question about an appointment.' })

    const alerted = (await db.query('select user_id from notifications where lead_id = $1', [lead.id])).rows.map((r) => r.user_id).sort()
    expect(alerted).toEqual([U.harbourA, U.harbourBoth].sort()) // never Business B's own staff
    expect(sent).toEqual([expect.objectContaining({ to: 'a.callbacks@harbour.test', kind: 'voice.callback', leadRef: lead.ref })])

    sent.length = 0
    await callback('2', { name: 'Blake Caller' })
    const leadB = await one(`select * from leads where contact_name = 'Blake Caller'`)
    expect(leadB.business_id).toBe(B.harbourB)
    expect(sent.map((m) => m.to)).toEqual(['b.callbacks@harbour.test'])
    const alertedB = (await db.query('select user_id from notifications where lead_id = $1', [leadB.id])).rows.map((r) => r.user_id)
    expect(alertedB).not.toContain(U.harbourA)
  })

  it('keeps no caller details on the call once the lead is saved', async () => {
    const call = await callback('1', { name: 'Casey Caller' })
    const row = await one('select capture, outcome, lead_id from voice_calls where id = $1', [call.callId])
    expect(row.capture).toEqual({})
    expect(row.outcome).toBe('callback')
    expect(row.lead_id).toBeTruthy()
  })

  it('counts minutes against the selected business only', async () => {
    const call = await sim.call(NUMBER)
    await call.press('2')
    tick(90)
    await call.hangUp()
    expect(await usedNow(B.harbourB)).toBe(11.5)
    expect(await usedNow(B.harbourA)).toBe(10)
  })
})

describe('80/100 boundaries', () => {
  it('one alert per business at 80%', async () => {
    await setUsed(B.harbourA, 79)
    const first = await sim.call(NUMBER)
    await first.press('1')
    tick(90)
    await first.hangUp()
    expect(await usedNow(B.harbourA)).toBe(80.5)
    expect(await alerts(B.harbourA, 'usage.warning')).toBe(1)

    const second = await sim.call(NUMBER)
    await second.press('1')
    tick(60)
    await second.hangUp()
    expect(await alerts(B.harbourA, 'usage.warning')).toBe(1)
    expect(await alerts(B.harbourB, 'usage.warning')).toBe(0)
    const entry = await one(`select details, level from activity_log where business_id = $1 and action = 'usage.warning'`, [B.harbourA])
    expect(entry).toMatchObject({ level: 'warning', details: { kind: 'voice_minutes', used: 80.5, limit: 100 } })
  })

  it('at the cap only that business switches to voicemail; the other stays live', async () => {
    await setUsed(B.harbourA, 100)
    const a = await sim.call(NUMBER)
    await a.press('1')
    expect(a.voicemail).toBe('Voicemail box A')
    expect(a.heard.at(-1)).toBe(VOICE_PROMPTS.voicemail('Harbour Business A'))
    expect(a.aiSecondsLeft).toBeNull()
    await a.hangUp()
    expect(await alerts(B.harbourA, 'usage.cap_reached')).toBe(1)

    const again = await sim.call(NUMBER)
    await again.press('1')
    expect(again.voicemail).toBe('Voicemail box A')
    expect(await alerts(B.harbourA, 'usage.cap_reached')).toBe(1) // once per cycle
    expect(await usedNow(B.harbourA)).toBe(100) // no overage

    const b = await sim.call(NUMBER)
    await b.press('2')
    expect(b.voicemail).toBeNull()
    expect(b.heard.at(-1)).toMatch(/AI receptionist for Harbour Business B/)
    expect(b.aiSecondsLeft).toBe(600)
    await b.hangUp()
  })

  it('with less than a minute left, the next call goes to voicemail', async () => {
    await setUsed(B.harbourA, 99.5)
    const call = await sim.call(NUMBER)
    await call.press('1')
    expect(call.voicemail).toBe('Voicemail box A')
  })

  it('a call cannot run past what is left: the AI stops and the caller goes to voicemail', async () => {
    await setUsed(B.harbourA, 98)
    const call = await sim.call(NUMBER)
    await call.press('1')
    expect(call.aiSecondsLeft).toBe(120)
    tick(130)
    await call.say('What are your hours?')
    expect(call.heard.at(-1)).toBe(VOICE_PROMPTS.timeUp('Harbour Business A'))
    expect(call.voicemail).toBe('Voicemail box A')
    tick(300) // time in voicemail is not AI time
    await call.event('call.ended')
    expect(await usedNow(B.harbourA)).toBe(100)
    expect(await alerts(B.harbourA, 'usage.cap_reached')).toBe(1)
  })
})

describe('duplicate events and concurrent calls', () => {
  it('a repeated event gets the same answer and counts once', async () => {
    const call = await sim.call(NUMBER)
    await call.press('1')
    tick(120)
    const ended = await call.event('call.ended')
    const replay = await call.event('call.ended', {}, { id: call.lastEvent.id })
    expect(replay.json).toEqual({ ...ended.json, duplicate: true })
    expect(await usedNow(B.harbourA)).toBe(12)
    const row = await one('select attempts from voice_events where id = $1', [call.lastEvent.id])
    expect(row.attempts).toBe(2)
  })

  it('a repeated callback event makes one lead', async () => {
    const call = await sim.call(NUMBER)
    await call.press('2')
    await call.say('callback')
    await call.say('Drew Caller')
    await call.say('555 010 7777')
    const last = await call.say('Following up on a quote.')
    const replay = await call.event('call.input', { input: 'Following up on a quote.' }, { id: call.lastEvent.id })
    expect(replay.json.duplicate).toBe(true)
    expect(replay.json.actions).toEqual(last.json.actions)
    expect(await count(`select count(*) as n from leads where contact_name = 'Drew Caller'`)).toBe(1)
    expect(sent.filter((m) => m.kind === 'voice.callback')).toHaveLength(1)
  })

  it('simultaneous calls cannot spend more than what is left', async () => {
    await setUsed(B.harbourA, 80) // 20 minutes left; each call may hold up to 10
    const calls = await Promise.all([1, 2, 3].map(() => sim.call(NUMBER)))
    await Promise.all(calls.map((c) => c.press('1')))
    const live = calls.filter((c) => c.aiSecondsLeft != null)
    expect(live.map((c) => c.aiSecondsLeft)).toEqual([600, 600])
    expect(calls.filter((c) => c.voicemail === 'Voicemail box A')).toHaveLength(1)

    tick(15 * 60) // both callers keep talking past their share
    await Promise.all(live.map((c) => c.say('What are your hours?')))
    await Promise.all(calls.map((c) => c.event('call.ended')))
    expect(await usedNow(B.harbourA)).toBe(100)

    const next = await sim.call(NUMBER)
    await next.press('1')
    expect(next.voicemail).toBe('Voicemail box A')
  })
})

describe('lost end-of-call events', () => {
  it('a session whose end never arrives is metered at its reserved time and stops holding minutes', async () => {
    await setUsed(B.harbourA, 80)
    const lost = await sim.call(NUMBER)
    await lost.press('1')
    expect(lost.aiSecondsLeft).toBe(600) // and then the provider never reports the end
    tick(13 * 60) // past 10 reserved minutes plus the 2-minute grace
    const next = await sim.call(NUMBER)
    await next.press('1')
    expect(await usedNow(B.harbourA)).toBe(90)
    expect(next.aiSecondsLeft).toBe(600)
    await next.hangUp()
    const row = await one('select ai_seconds, outcome from voice_calls where id = $1', [lost.callId])
    expect(row).toEqual({ ai_seconds: 600, outcome: 'hung_up' })
  })
})

describe('provider outage', () => {
  it('the approved fallback takes the call and the incident is flagged', async () => {
    const call = await sim.call(NUMBER)
    await call.press('1')
    tick(45)
    await call.fail('provider_timeout')
    expect(call.voicemail).toBe('Voicemail box A')
    const entry = await one(
      `select level, details from activity_log where business_id = $1 and action = 'voice.fallback' order by id desc limit 1`,
      [B.harbourA],
    )
    expect(entry).toMatchObject({ level: 'error', details: { reason: 'provider_timeout', to: 'voicemail', incident: true, callId: call.callId } })
    expect(await usedNow(B.harbourA)).toBe(10.75) // the 45 seconds of AI before the outage
  })

  it('a failing AI answer service also falls back and is flagged', async () => {
    const broken = buildVoiceApp({ voiceAiProvider: createBrokenChatProvider() })
    await broken.ready()
    try {
      const call = await simulatorFor(broken).call(NUMBER)
      await call.press('2')
      await call.say('What are your hours?')
      expect(call.voicemail).toBe('Voicemail box B')
      expect(await alerts(B.harbourB, 'voice.fallback')).toBeGreaterThanOrEqual(1)
      const entry = await one(`select details from activity_log where business_id = $1 and action = 'voice.fallback' order by id desc limit 1`, [B.harbourB])
      expect(entry.details).toMatchObject({ reason: 'ai_service_failure', incident: true })
    } finally {
      await broken.close()
    }
  })

  it('a business with no approved fallback gets a neutral goodbye, not a guess', async () => {
    await db.query('update businesses set fallback_destination = null where id = $1', [B.harbourB])
    try {
      await setUsed(B.harbourB, 100)
      const call = await sim.call(NUMBER)
      await call.press('2')
      expect(call.heard.at(-1)).toBe(VOICE_PROMPTS.noFallback('Harbour Business B'))
      expect(call.actions.at(-1)).toEqual({ type: 'hangup' })
    } finally {
      await db.query(`update businesses set fallback_destination = 'Voicemail box B' where id = $1`, [B.harbourB])
    }
  })
})

describe('signed events and reconciliation', () => {
  const post = (body, headers = {}) =>
    app.inject({ method: 'POST', url: '/api/voice/events', payload: body, headers: { 'content-type': 'application/json', ...headers } })

  it('refuses unsigned, wrongly signed and stale events', async () => {
    const body = JSON.stringify({ id: 'x-1', type: 'call.started', callId: 'x-call-1', to: NUMBER })
    expect((await post(body)).statusCode).toBe(401)
    expect((await post(body, { [SIGNATURE_HEADER]: signEvent('wrong-secret', body, { now: clock }) })).statusCode).toBe(401)
    expect((await post(body, { [SIGNATURE_HEADER]: signEvent(SECRET, body, { now: clock - 10 * 60_000 }) })).statusCode).toBe(401)
    const tampered = body.replace('x-call-1', 'x-call-2')
    expect((await post(tampered, { [SIGNATURE_HEADER]: signEvent(SECRET, body, { now: clock }) })).statusCode).toBe(401)
    expect(await count(`select count(*) as n from voice_calls where id like 'x-call-%'`)).toBe(0)
  })

  it('answers 404 for an unknown call and 422 for a bad event, without keeping either', async () => {
    const unknown = JSON.stringify({ id: 'x-2', type: 'call.input', callId: 'no-such-call', input: '1' })
    expect((await post(unknown, { [SIGNATURE_HEADER]: signEvent(SECRET, unknown, { now: clock }) })).statusCode).toBe(404)
    const bad = JSON.stringify({ id: 'x-3', type: 'call.recorded', callId: 'c' })
    expect((await post(bad, { [SIGNATURE_HEADER]: signEvent(SECRET, bad, { now: clock }) })).statusCode).toBe(422)
    expect(await count(`select count(*) as n from voice_events where id in ('x-2', 'x-3')`)).toBe(0)
  })

  it('is off (503) when no secret is configured', async () => {
    const off = buildApp({ db, autoDeliver: false })
    await off.ready()
    const res = await off.inject({ method: 'POST', url: '/api/voice/events', payload: { id: 'a', type: 'call.started', callId: 'b' } })
    expect(res.statusCode).toBe(503)
    await off.close()
  })

  it('an unknown or cancelled number hears a neutral message', async () => {
    const call = await sim.call('+1 555 000 0000')
    expect(call.heard).toEqual([VOICE_PROMPTS.unavailable()])
    expect(call.ended).toBe(true)
  })

  it('logs a mismatch when the provider’s seconds differ from Pulse’s', async () => {
    const call = await sim.call(NUMBER)
    await call.press('1')
    tick(100)
    await call.hangUp()
    expect((await one('select ai_seconds from voice_calls where id = $1', [call.callId])).ai_seconds).toBe(100)
    await call.reportUsage(102) // within tolerance
    expect(await alerts(B.harbourA, 'voice.usage_mismatch')).toBe(0)
    const other = await sim.call(NUMBER)
    await other.press('1')
    tick(100)
    await other.hangUp()
    await other.reportUsage(160)
    const entry = await one(`select details from activity_log where business_id = $1 and action = 'voice.usage_mismatch'`, [B.harbourA])
    expect(entry.details).toMatchObject({ callId: other.callId, pulseSeconds: 100, providerSeconds: 160 })
  })

  it('logs a retried delivery of a new event', async () => {
    const call = await sim.call(NUMBER)
    await call.press('1')
    const body = JSON.stringify({ id: `${call.callId}:retry`, type: 'call.input', callId: call.callId, input: 'What are your hours?' })
    const res = await post(body, { [SIGNATURE_HEADER]: signEvent(SECRET, body, { now: clock }), 'x-pulse-voice-attempt': '2' })
    expect(res.statusCode).toBe(200)
    const entry = await one(`select details from activity_log where action = 'voice.event_retried' order by id desc limit 1`)
    expect(entry.details).toMatchObject({ eventId: `${call.callId}:retry`, attempt: 2 })
  })
})

describe('approval and rollback', () => {
  it('turning the voice channel off sends callers to voicemail and keeps every lead', async () => {
    await callback('1', { name: 'Emery Caller' })
    const before = (await db.query(`select id, ref from leads where business_id = $1 order by id`, [B.harbourA])).rows

    // Admin turns Business A's voice channel off (confirmed in the admin screen).
    let res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'admin@pulse.test', password: DEV_AUTH.password } })
    const challenge = res.cookies.find((c) => c.name === 'pulse_mfa').value
    res = await app.inject({ method: 'POST', url: '/api/auth/mfa', payload: { code: totp(DEV_AUTH.totpSecret) }, headers: { cookie: `pulse_mfa=${challenge}` } })
    const cookie = `pulse_session=${res.cookies.find((c) => c.name === 'pulse_session').value}`
    const csrf = (await app.inject({ url: '/api/auth/csrf', headers: { cookie } })).json().token
    const channel = await one(`select id from channels where business_id = $1 and kind = 'voice'`, [B.harbourA])
    const toggle = (state) =>
      app.inject({ method: 'PATCH', url: `/api/admin/channels/${channel.id}`, payload: { state }, headers: { cookie, 'x-csrf-token': csrf } })
    expect((await toggle('off')).statusCode).toBe(200)

    const call = await sim.call(NUMBER)
    await call.press('1')
    expect(call.voicemail).toBe('Voicemail box A')
    expect(call.aiSecondsLeft).toBeNull()
    const b = await sim.call(NUMBER)
    await b.press('2')
    expect(b.aiSecondsLeft).not.toBeNull() // Business B is untouched
    await b.hangUp()

    const after = (await db.query(`select id, ref from leads where business_id = $1 order by id`, [B.harbourA])).rows
    expect(after).toEqual(before)
    expect(after.some((l) => l.ref)).toBe(true)
    expect(await alerts(B.harbourA, 'channel.state_changed')).toBeGreaterThanOrEqual(1)

    // Rolling forward again: the AI answers Business A's calls once more.
    expect((await toggle('on')).statusCode).toBe(200)
    const back = await sim.call(NUMBER)
    await back.press('1')
    expect(back.aiSecondsLeft).not.toBeNull()
    await back.hangUp()
  })
})

describe('cycle reset', () => {
  it('both counters reset at the next cycle boundary; past totals stay auditable', async () => {
    await setUsed(B.harbourA, 100)
    await setUsed(B.harbourB, 73)
    const capped = await sim.call(NUMBER)
    await capped.press('1')
    expect(capped.voicemail).toBe('Voicemail box A')
    const oldCycle = cycleFor(todayIn(TZ, new Date(clock)), 1)

    // Jump to 00:30 on the next cycle's first day in the businesses' time zone (billing day 1).
    const [y, m] = oldCycle.end.split('-').map(Number)
    const next = new Date(Date.UTC(y, m - 1, Number(oldCycle.end.split('-')[2]) + 1, 5, 30)) // 00:30 Toronto (EST)
    clock = next.getTime()
    expect(todayIn(TZ, new Date(clock))).not.toBe(oldCycle.end)

    expect(await usedNow(B.harbourA)).toBe(0)
    expect(await usedNow(B.harbourB)).toBe(0)
    const fresh = await sim.call(NUMBER)
    await fresh.press('1')
    expect(fresh.aiSecondsLeft).toBe(600)
    expect(fresh.voicemail).toBeNull()
    await fresh.hangUp()

    const past = await usageRows(db, { businessIds: [B.harbourA, B.harbourB], cycle: 'previous', now: new Date(clock) })
    expect(past.find((r) => r.businessId === B.harbourA).voiceMinutesUsed).toBe(100)
    expect(past.find((r) => r.businessId === B.harbourB).voiceMinutesUsed).toBe(73)
  })
})
