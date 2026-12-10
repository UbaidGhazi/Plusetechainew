import {
  USAGE_WARN_RATIO,
  VOICE_MAX_CALL_MINUTES,
  VOICE_MENU_ATTEMPTS,
  VOICE_NUMBER_ATTEMPTS,
  VOICE_PROMPTS as P,
  VOICE_RECONCILE_TOLERANCE_SECONDS,
  callbackNumber,
  fieldErrors,
  hoursInWords,
  menuChoice,
  nextBusinessDay,
  todayIn,
  voiceEventSchema,
  wantsCallback,
} from '@pulse/shared'
import { ATTEMPT_HEADER, SIGNATURE_HEADER, verifySignature } from '@pulse/voice'
import { sendError } from '../errors.js'
import { usageRows } from '../usage.js'
import { logActivity, logOncePerCycle } from '../activity.js'
import { enqueueNotifications, staffOf } from '../notifications.js'

// Phone receptionist (plan Section 9, handoff pages 4-6).
//
// The voice provider (simulated until a real one is approved) posts signed events here and gets
// back what the caller should hear next. One shared number serves several businesses:
//
//   menu (not AI, not billed) -> caller picks a business -> AI session for that business only
//   -> answers from its approved FAQs, or takes name, callback number and reason -> a phone lead
//   for that business, an alert to its staff and a summary to its callback inbox.
//
// An unclear choice is asked once more, then the call ends: no business is guessed and nothing
// about the caller is collected. Audio is never recorded.
//
// Minutes: each business has its own allowance per billing cycle. Starting an AI session locks
// the business's voice channel row and reserves up to VOICE_MAX_CALL_MINUTES of what is left
// (allowance - used - held by other live calls), so simultaneous calls cannot go past the cap.
// The provider is told how many AI seconds the call may use; when they run out the caller goes
// to voicemail. Actual session seconds are metered when the session ends, once per call
// (provider_event_id voice:<callId>), and compared with what the provider reports.
// At 80% one warning per business per cycle; at the cap that business's callers go to its
// voicemail fallback while the other business stays live. No overage, no rollover.

const say = (text) => ({ type: 'say', text })
const gather = (input = 'speech') => ({ type: 'gather', input })
const HANGUP = { type: 'hangup' }
const STALE_GRACE_SECONDS = 120

export default async function voiceRoutes(app, { secret, aiProvider, notifier, rateLimit, now = () => Date.now() }) {
  const { db } = app
  const clock = () => new Date(now())

  // Signatures cover the exact bytes sent, so keep the raw body (this plugin's routes only).
  app.addContentTypeParser('application/json', { parseAs: 'string', bodyLimit: 16_384 }, (request, body, done) => {
    request.rawBody = body
    try {
      done(null, body ? JSON.parse(body) : {})
    } catch {
      const err = new Error('bad json')
      err.statusCode = 400
      done(err)
    }
  })

  /** The voice channels on a number, in menu order, with what each call needs to know. */
  async function optionsFor(q, digits, { channelId = null, lock = false } = {}) {
    const { rows } = await q.query(
      `select c.id, c.state, c.monthly_limit, b.id as business_id, b.name, b.tenant_id, b.time_zone, b.hours,
              b.fallback_destination, b.callback_inbox, t.status as tenant_status, coalesce(p.allowances, '{}') || t.allowances as allowances
         from channels c join businesses b on b.id = c.business_id join tenants t on t.id = b.tenant_id
         left join subscriptions s on s.business_id = b.id
         left join plans p on p.code = s.plan_code and p.version = s.plan_version
        where c.kind = 'voice' and ${channelId ? 'c.id = $1' : "regexp_replace(coalesce(c.phone_number, ''), '\\D', '', 'g') = $1"}
        order by b.name ${lock ? 'for update of c' : ''}`,
      [channelId ?? digits],
    )
    return rows
  }

  const callAt = async (q, id) => (await q.query('select * from voice_calls where id = $1 for update', [id])).rows[0] ?? null

  const updateCall = (q, id, fields) => {
    const keys = Object.keys(fields)
    return q.query(
      `update voice_calls set ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} where id = $1`,
      [id, ...keys.map((k) => (k === 'capture' ? JSON.stringify(fields[k]) : fields[k]))],
    )
  }

  const entryFor = (option, action, level, details) => ({
    tenantId: option.tenant_id, businessId: option.business_id, action, entityType: 'channel', entityId: option.id, level, details,
  })

  /** Minutes used this cycle and the allowance, for one business. */
  async function usageOf(q, option) {
    const [usage] = await usageRows(q, { businessIds: [option.business_id], now: clock() })
    const limit = option.monthly_limit ?? option.allowances?.voiceMinutes ?? null
    return { used: usage.voiceMinutesUsed, limit, cycle: { cycleStart: usage.cycleStart, cycleEnd: usage.cycleEnd } }
  }

  /** Logs the 80% warning and the cap, each once per business per cycle. */
  async function checkThresholds(q, option, { used, limit, cycle }) {
    if (limit == null || limit <= 0) return
    const details = { kind: 'voice_minutes', used, limit, ...cycle }
    if (used >= limit * USAGE_WARN_RATIO) await logOncePerCycle(q, entryFor(option, 'usage.warning', 'warning', details))
    if (used >= limit) await logOncePerCycle(q, entryFor(option, 'usage.cap_reached', 'warning', details))
  }

  /** Flags a gap between Pulse's and the provider's measure of the session. */
  async function reconcile(q, call, option) {
    if (call.ai_seconds == null || call.provider_seconds == null) return
    const diff = Math.abs(call.ai_seconds - call.provider_seconds)
    if (diff <= VOICE_RECONCILE_TOLERANCE_SECONDS) return
    await logActivity(q, {
      ...entryFor(option, 'voice.usage_mismatch', 'warning', {
        callId: call.id, pulseSeconds: call.ai_seconds, providerSeconds: call.provider_seconds,
      }),
    })
  }

  /**
   * Ends the AI session, if one is running, and meters it: actual seconds, never more than the
   * call reserved (after that the caller was sent to voicemail, which is not AI time).
   */
  async function endSession(q, call) {
    if (!call.ai_started_at || call.ai_ended_at) return call
    const [option] = await optionsFor(q, null, { channelId: call.channel_id })
    const started = new Date(call.ai_started_at).getTime()
    const seconds = Math.max(0, Math.min(Math.round((now() - started) / 1000), call.reserved_seconds ?? Infinity))
    const ended = { ...call, ai_ended_at: clock().toISOString(), ai_seconds: seconds }
    await updateCall(q, call.id, { ai_ended_at: ended.ai_ended_at, ai_seconds: seconds })
    if (seconds > 0) {
      // Minutes to two decimals, rounded up so a short session is never free.
      const minutes = Math.ceil((seconds / 60) * 100) / 100
      await q.query(
        `insert into usage_events (business_id, channel_kind, kind, quantity, occurred_at, provider_event_id, session_id)
         values ($1, 'voice', 'voice_minutes', $2, $3, $4, $5)
         on conflict (provider_event_id) do nothing`,
        [call.business_id, minutes, new Date(started).toISOString(), `voice:${call.id}`, call.id],
      )
    }
    if (option) {
      await checkThresholds(q, option, await usageOf(q, option))
      await reconcile(q, ended, option)
    }
    return ended
  }

  /** Sends the caller to the business's approved voicemail fallback (or a neutral goodbye). */
  async function toVoicemail(q, call, option, intro = P.voicemail) {
    const outcome = option.fallback_destination ? 'voicemail' : 'no_fallback'
    await updateCall(q, call.id, { state: 'ended', outcome, capture: {} })
    const actions = option.fallback_destination
      ? [say(intro(option.name)), { type: 'voicemail', destination: option.fallback_destination }]
      : [say(P.noFallback(option.name)), HANGUP]
    return { actions, aiSecondsLeft: null }
  }

  const secondsLeft = (call) =>
    Math.max(0, (call.reserved_seconds ?? 0) - Math.round((now() - new Date(call.ai_started_at).getTime()) / 1000))

  /** Caller picked a business: start its AI session if it is live and has minutes left. */
  async function select(q, call, picked) {
    const [option] = await optionsFor(q, null, { channelId: picked.id, lock: true })
    const base = { business_id: option.business_id, channel_id: option.id, tenant_id: option.tenant_id }
    await updateCall(q, call.id, base)
    if (option.state !== 'on' || option.tenant_status !== 'active') return toVoicemail(q, call, option)

    // A call whose end the provider never reported would hold its share forever: once its
    // reserved time (plus a grace period) is over, meter it at that time and release it.
    const { rows: stale } = await q.query(
      `select * from voice_calls
        where business_id = $1 and id <> $2 and ai_started_at is not null and ai_ended_at is null
          and ai_started_at + make_interval(secs => reserved_seconds + $3) < $4
        for update`,
      [option.business_id, call.id, STALE_GRACE_SECONDS, clock().toISOString()],
    )
    for (const s of stale) {
      await endSession(q, s)
      await updateCall(q, s.id, { state: 'ended', outcome: s.outcome ?? 'hung_up', capture: {} })
    }

    const usage = await usageOf(q, option)
    let reserve = VOICE_MAX_CALL_MINUTES * 60
    if (usage.limit != null) {
      const { rows } = await q.query(
        `select coalesce(sum(reserved_seconds), 0)::int as held from voice_calls
          where business_id = $1 and ai_started_at is not null and ai_ended_at is null and id <> $2`,
        [option.business_id, call.id],
      )
      const left = Math.floor(usage.limit * 60 - usage.used * 60 - rows[0].held)
      if (left < 60) {
        await checkThresholds(q, option, { ...usage, used: Math.max(usage.used, usage.limit) })
        return toVoicemail(q, call, option)
      }
      reserve = Math.min(reserve, left)
    }
    await updateCall(q, call.id, { state: 'ai', ai_started_at: clock().toISOString(), reserved_seconds: reserve })
    return {
      actions: [say(P.welcome(option.name, hoursInWords(option.hours))), gather('speech')],
      aiSecondsLeft: reserve,
    }
  }

  async function saveLead(q, call, option, capture) {
    const today = todayIn(option.time_zone, clock())
    const { rows } = await q.query(
      `insert into leads (business_id, channel, contact_name, contact_phone, request, status, next_action, due_date)
       values ($1, 'phone', $2, $3, $4, 'new', 'Call back', $5)
       returning id, ref`,
      [option.business_id, capture.name, capture.phone, capture.reason, nextBusinessDay(today)],
    )
    const lead = rows[0]
    await logActivity(q, {
      tenantId: option.tenant_id, businessId: option.business_id, action: 'lead.created', entityType: 'lead', entityId: lead.id,
      details: { channel: 'phone', callId: call.id },
    })
    await enqueueNotifications(q, { userIds: await staffOf(q, option.business_id), kind: 'lead.new', leadId: lead.id, businessId: option.business_id })
    return lead
  }

  /** The provider's AI service is down: the approved fallback takes over and it is flagged. */
  async function outage(q, call, option, reason) {
    const ended = await endSession(q, call)
    await logActivity(q, entryFor(option, 'voice.fallback', 'error', { reason, to: 'voicemail', incident: true, callId: call.id }))
    return toVoicemail(q, ended, option)
  }

  async function onInput(q, call, input, after) {
    if (call.state === 'ended') return { actions: [HANGUP], aiSecondsLeft: null }

    if (call.state === 'menu') {
      const options = await optionsFor(q, call.phone_number)
      const choice = menuChoice(input, options.map((o) => o.name))
      if (choice != null) return select(q, call, options[choice])
      const attempts = call.menu_attempts + 1
      if (attempts >= VOICE_MENU_ATTEMPTS) {
        await updateCall(q, call.id, { menu_attempts: attempts, state: 'ended', outcome: 'unclear' })
        return { actions: [say(P.menuUnclear()), HANGUP], aiSecondsLeft: null }
      }
      await updateCall(q, call.id, { menu_attempts: attempts })
      return { actions: [say(P.menuRetry(options.map((o) => o.name))), gather('digits_or_speech')], aiSecondsLeft: null }
    }

    // In the AI session from here on.
    const [option] = await optionsFor(q, null, { channelId: call.channel_id })
    const left = secondsLeft(call)
    if (left <= 0) {
      const ended = await endSession(q, call)
      await logActivity(q, entryFor(option, 'voice.fallback', 'warning', { reason: 'time_reserved_used', to: 'voicemail', callId: call.id }))
      return toVoicemail(q, ended, option, P.timeUp)
    }
    const next = (actions) => ({ actions, aiSecondsLeft: left })
    const text = String(input ?? '').trim()
    const capture = call.capture ?? {}

    if (call.state === 'ai') {
      if (!wantsCallback(text)) {
        const { rows: faqs } = await q.query(
          `select f.question, f.answer from faqs f
            where f.faq_set_id = (select id from faq_sets where business_id = $1 order by version desc limit 1)
            order by f.position`,
          [option.business_id],
        )
        let answer
        try {
          answer = text ? await aiProvider.answer({ message: text, faqs }) : null
        } catch (err) {
          after.push(() => app.log.warn({ err }, 'voice AI provider failed'))
          return outage(q, call, option, 'ai_service_failure')
        }
        if (answer) return next([say(answer), say(P.anythingElse()), gather('speech')])
        await updateCall(q, call.id, { state: 'capture_name' })
        return next([say(P.askName(false)), gather('speech')])
      }
      await updateCall(q, call.id, { state: 'capture_name' })
      return next([say(P.askName(true)), gather('speech')])
    }

    if (call.state === 'capture_name') {
      const name = text.slice(0, 100)
      if (!name) return next([say(P.askName(true)), gather('speech')])
      await updateCall(q, call.id, { state: 'capture_number', capture: { ...capture, name } })
      return next([say(P.askNumber()), gather('digits_or_speech')])
    }

    if (call.state === 'capture_number') {
      const phone = callbackNumber(text)
      if (phone) {
        await updateCall(q, call.id, { state: 'capture_reason', capture: { ...capture, phone } })
        return next([say(P.askReason()), gather('speech')])
      }
      const attempts = call.number_attempts + 1
      if (attempts < VOICE_NUMBER_ATTEMPTS) {
        await updateCall(q, call.id, { number_attempts: attempts })
        return next([say(P.askNumberAgain()), gather('digits_or_speech')])
      }
      await endSession(q, call)
      await updateCall(q, call.id, { number_attempts: attempts, state: 'ended', outcome: 'no_number', capture: {} })
      return { actions: [say(P.noNumber()), HANGUP], aiSecondsLeft: null }
    }

    // capture_reason: save the callback request for this business only.
    const reason = text.slice(0, 1000) || 'Callback requested by phone.'
    const lead = await saveLead(q, call, option, { ...capture, reason })
    await endSession(q, call)
    await updateCall(q, call.id, { state: 'ended', outcome: 'callback', capture: {}, lead_id: lead.id, ended_at: clock().toISOString() })
    after.push(() => notifier?.kick())
    after.push(() => sendCallbackSummary(option, lead))
    return { actions: [say(P.done(option.name)), HANGUP], aiSecondsLeft: null }
  }

  /** The callback summary goes only to the selected business's callback inbox. */
  async function sendCallbackSummary(option, lead) {
    if (!option.callback_inbox || !notifier?.sender) return
    try {
      await notifier.sender.send({ to: option.callback_inbox, name: option.name, kind: 'voice.callback', leadRef: lead.ref, businessName: option.name })
    } catch {
      await logActivity(db, {
        tenantId: option.tenant_id, businessId: option.business_id, action: 'notification.failed', entityType: 'lead', entityId: lead.id,
        level: 'error', details: { kind: 'voice.callback', channel: 'callback_inbox', attempt: 1, willRetry: false },
      })
    }
  }

  async function handle(q, event, attempt, after) {
    if (event.type === 'call.started') {
      const digits = String(event.to ?? '').replace(/\D/g, '')
      const existing = await callAt(q, event.callId)
      if (existing) return { actions: [HANGUP], aiSecondsLeft: null }
      const options = digits ? await optionsFor(q, digits) : []
      const tenants = [...new Set(options.map((o) => o.tenant_id))]
      const open = options.length > 0 && options.some((o) => o.tenant_status !== 'cancelled')
      await q.query(
        `insert into voice_calls (id, phone_number, tenant_id, state, outcome, started_at, ended_at)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [event.callId, digits, tenants.length === 1 ? tenants[0] : null, open ? 'menu' : 'ended', open ? null : 'unavailable',
          clock().toISOString(), open ? null : clock().toISOString()],
      )
      if (!open) return { actions: [say(P.unavailable()), HANGUP], aiSecondsLeft: null }
      return { actions: [say(P.menu(options.map((o) => o.name))), gather('digits_or_speech')], aiSecondsLeft: null }
    }

    const call = await callAt(q, event.callId)
    if (!call) return null
    if (attempt > 1 && call.business_id) {
      // Our earlier answer to this event failed (5xx or timeout) and the provider retried it.
      await logActivity(q, {
        tenantId: call.tenant_id, businessId: call.business_id, action: 'voice.event_retried', entityType: 'channel', entityId: call.channel_id,
        details: { eventId: event.id, type: event.type, attempt },
      })
    }

    if (event.type === 'call.input') return onInput(q, call, event.input, after)

    if (event.type === 'session.failed') {
      if (call.state === 'ended') return { actions: [HANGUP], aiSecondsLeft: null }
      if (!call.channel_id) {
        // Still in the menu: no business chosen, so nothing to hand over; end politely.
        await updateCall(q, call.id, { state: 'ended', outcome: 'unavailable', ended_at: clock().toISOString() })
        return { actions: [say(P.unavailable()), HANGUP], aiSecondsLeft: null }
      }
      const [option] = await optionsFor(q, null, { channelId: call.channel_id })
      return outage(q, call, option, event.reason || 'provider_failure')
    }

    if (event.type === 'call.ended') {
      await endSession(q, call)
      // A caller who hangs up halfway leaves no partial details behind.
      await updateCall(q, call.id, {
        state: 'ended', outcome: call.outcome ?? 'hung_up', capture: {}, ended_at: call.ended_at ?? clock().toISOString(),
      })
      return { actions: [], aiSecondsLeft: null }
    }

    // usage.reported
    await updateCall(q, call.id, { provider_seconds: event.seconds ?? 0 })
    if (call.channel_id) {
      const [option] = await optionsFor(q, null, { channelId: call.channel_id })
      await reconcile(q, { ...call, provider_seconds: event.seconds ?? 0 }, option)
    }
    return { actions: [], aiSecondsLeft: null }
  }

  app.post('/api/voice/events', { config: { access: 'visitor', crossSite: true, rateLimit } }, async (request, reply) => {
    if (!secret) {
      return reply.code(503).send({ error: { code: 'voice_not_configured', message: 'The phone receptionist is not set up here.' } })
    }
    const check = verifySignature(secret, request.rawBody ?? '', request.headers[SIGNATURE_HEADER], { now: now() })
    if (check !== 'ok') return sendError(reply, 401)
    const parsed = voiceEventSchema.safeParse(request.body ?? {})
    if (!parsed.success) return sendError(reply, 422, { fieldErrors: fieldErrors(parsed.error) })
    const event = parsed.data
    const attempt = Math.max(1, Math.min(Number(request.headers[ATTEMPT_HEADER]) || 1, 100))

    const after = []
    const unknownCall = new Error('unknown call')
    const result = await db.transaction(async (tx) => {
      const fresh = await tx.query(
        `insert into voice_events (id, call_id, type, attempts) values ($1, $2, $3, $4)
         on conflict (id) do nothing returning id`,
        [event.id, event.callId, event.type, attempt],
      )
      if (!fresh.rows[0]) {
        // A repeat of an event already handled: same answer, nothing counted twice.
        const { rows } = await tx.query(
          'update voice_events set attempts = attempts + 1 where id = $1 returning response, call_id',
          [event.id],
        )
        if (rows[0].call_id !== event.callId) return { status: 409 }
        return { status: 200, body: { ...(rows[0].response ?? { actions: [], aiSecondsLeft: null }), duplicate: true } }
      }
      const body = await handle(tx, event, attempt, after)
      if (!body) throw unknownCall // roll back, so the event id is not kept for a call we don't know
      await tx.query('update voice_events set response = $2 where id = $1', [event.id, JSON.stringify(body)])
      return { status: 200, body }
    }).catch((err) => {
      if (err === unknownCall) return { status: 404 }
      throw err
    })
    if (result.status !== 200) return sendError(reply, result.status)
    for (const task of after) Promise.resolve().then(task).catch((err) => app.log.error({ err }, 'voice follow-up failed'))
    return result.body
  })
}
