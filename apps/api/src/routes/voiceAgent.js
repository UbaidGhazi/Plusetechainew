import { sendError } from '../errors.js'
import { BUSY, twiml } from '../voice/twilio.js'
import { STREAM_PATH } from '../voice/call.js'
import { VOICE_CHOICES } from '../voice/receptionist.js'

// AI receptionist routes (docs/ai-receptionist-plan.md, step 5).
//
//   POST /api/voice/<telnyx|twilio>/incoming         a call came in -> connect it to the voice bridge
//   POST /api/voice/<telnyx|twilio>/transfer-result  the team's phone answered or not -> hang up, or back to the agent
//   POST /api/voice/<telnyx|twilio>/briefing         what the staff member hears before a transfer connects
//   POST /api/voice/<telnyx|twilio>/accept           the staff member pressed 1 -> connect; anything else -> hang up on them
//   POST /api/voice/<telnyx|twilio>/dropped          the audio broke off mid-call -> back to the agent, once
//   POST /api/admin/voice/test-call          admins: a one-off token for the browser test phone
//   GET  /api/admin/voice/calls              admins: the latest calls and this month's minutes and cost
//
// Every request from the phone company must carry its valid signature (voice/telnyx.js, voice/twilio.js).
// receptionist is null when the voice agent is not configured: the phone routes answer 503.

const TWIML = 'text/xml; charset=utf-8'

export default async function voiceAgentRoutes(app, { receptionist, businessId = null, rateLimit = { max: 120, timeWindow: '1 minute' } }) {
  // Phone companies post form fields. Twilio signs the fields, Telnyx the exact body: keep both (this
  // plugin's routes only).
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 16_384 }, (request, body, done) => {
    request.rawBody = body
    done(null, Object.fromEntries(new URLSearchParams(body)))
  })

  const phoneRoute = { config: { access: 'visitor', rateLimit } }

  // The same routes for each phone company; only the one that is set up answers.
  for (const provider of ['telnyx', 'twilio']) {
    const fromPhone = (request, reply) => {
      if (!receptionist?.canTakeCalls || receptionist.phone.name !== provider) {
        sendError(reply, 503)
        return false
      }
      const { headers, rawBody, body } = request
      if (!receptionist.validRequest({ url: `${receptionist.publicUrl}${request.url}`, headers, rawBody, body: body ?? {} })) {
        request.log.warn(`voice: ${provider} request refused (signature)`)
        sendError(reply, 403)
        return false
      }
      return true
    }

    app.post(`/api/voice/${provider}/incoming`, phoneRoute, async (request, reply) => {
      if (!fromPhone(request, reply)) return reply
      const { CallSid: callSid, AccountSid: accountSid, From: from } = request.body ?? {}
      if (!callSid || (provider === 'telnyx' && !accountSid)) return sendError(reply, 400)
      if (!(await receptionist.callAllowed(from))) return reply.type(TWIML).send(twiml.sayAndHangUp(BUSY))
      return reply.type(TWIML).send(receptionist.streamTwiml({ callSid, accountSid, from }))
    })

    // Played to the staff member who answers a transfer, before the caller is connected.
    app.post(`/api/voice/${provider}/briefing`, phoneRoute, async (request, reply) => {
      if (!fromPhone(request, reply)) return reply
      const payload = receptionist.verifyToken(request.query?.token)
      if (!payload) return sendError(reply, 403)
      return reply.type(TWIML).send(receptionist.briefingTwiml(payload))
    })

    app.post(`/api/voice/${provider}/accept`, phoneRoute, async (request, reply) => {
      if (!fromPhone(request, reply)) return reply
      const payload = receptionist.verifyToken(request.query?.token)
      if (!payload) return sendError(reply, 403)
      if (request.body?.Digits !== '1') return reply.type(TWIML).send(twiml.hangUp())
      receptionist.take(payload.c)
      return reply.type(TWIML).send(twiml.connect())
    })

    // The call goes on after its audio stream ended without a hang-up: the connection broke.
    app.post(`/api/voice/${provider}/dropped`, phoneRoute, async (request, reply) => {
      if (!fromPhone(request, reply)) return reply
      const { CallSid: callSid, AccountSid: accountSid } = request.body ?? {}
      const payload = receptionist.verifyToken(request.query?.token)
      if (!payload || payload.c !== callSid) return sendError(reply, 403)
      request.log.warn('voice: the audio connection dropped, reconnecting the caller')
      return reply.type(TWIML).send(receptionist.streamTwiml({ callSid, accountSid, from: payload.f, resume: 'dropped', voice: payload.v }))
    })

    app.post(`/api/voice/${provider}/transfer-result`, phoneRoute, async (request, reply) => {
      if (!fromPhone(request, reply)) return reply
      const { CallSid: callSid, AccountSid: accountSid, } = request.body ?? {}
      const payload = receptionist.verifyToken(request.query?.token)
      if (!payload || payload.c !== callSid) return sendError(reply, 403)
      // Not the reported status: a voicemail that picked up also counts as "completed" there.
      if (receptionist.wasTaken(callSid)) return reply.type(TWIML).send(twiml.hangUp())
      // No answer, busy, voicemail or failed: the caller goes back to the agent, which offers a callback.
      return reply.type(TWIML).send(receptionist.streamTwiml({ callSid, accountSid, from: payload.f, resume: 'no_answer', voice: payload.v }))
    })
  }

  app.post('/api/admin/voice/test-call', { config: { access: ['admin'] } }, async (request, reply) => {
    if (!receptionist) return sendError(reply, 503, { message: 'The voice agent is off. Set DEEPGRAM_API_KEY and VOICE_WEBHOOK_SECRET, then restart the API.' })
    return { token: receptionist.testToken(), path: STREAM_PATH }
  })

  // The latest calls and this month's minutes with an estimated cost. Caller numbers are masked.
  app.get('/api/admin/voice/calls', { config: { access: ['admin'] } }, async () => {
    if (!businessId) return { calls: [], month: { calls: 0, minutes: 0, estimatedCostUsd: 0 }, rates: COST_PER_MINUTE_USD }
    const [{ rows: calls }, { rows: [m] }] = await app.db.together((q) => Promise.all([q.query(
      `select id, call_sid as "callSid", caller_phone as "callerPhone", test, started_at as "startedAt", duration_seconds as "durationSeconds",
              outcome, end_reason as "endReason", summary, lead_id as "leadId", voice
         from receptionist_calls where business_id = $1 order by started_at desc limit 50`,
      [businessId],
    ), q.query(
      `select count(*)::int as calls, coalesce(sum(duration_seconds), 0)::int as seconds,
              coalesce(sum(ceil(duration_seconds / 60.0)) filter (where test), 0)::int as "testMinutes",
              coalesce(sum(ceil(duration_seconds / 60.0)) filter (where not test), 0)::int as "phoneMinutes"
         from receptionist_calls where business_id = $1 and started_at >= date_trunc('month', now())`,
      [businessId],
    )]))
    const monthCost = (m.testMinutes + m.phoneMinutes) * COST_PER_MINUTE_USD.deepgram + m.phoneMinutes * COST_PER_MINUTE_USD.twilio
    return {
      calls: calls.map((c) => ({ ...c, callerPhone: maskPhone(c.callerPhone), estimatedCostUsd: costOf(c.durationSeconds, c.test) })),
      month: { calls: m.calls, minutes: Math.ceil(m.seconds / 60), estimatedCostUsd: Math.round(monthCost * 1000) / 1000 },
      rates: COST_PER_MINUTE_USD,
    }
  })

  // The receptionist's voice (docs/leads-revenue-agents-plan.md, part 5): one voice for every call,
  // or the ticked voices taking turns call by call. Admins only; each change is in the activity log.
  app.get('/api/admin/voice/settings', { config: { access: ['admin'] } }, async () => {
    const { rows: [s] } = businessId
      ? await app.db.query(`select mode, voice, rotation from receptionist_settings where business_id = $1`, [businessId])
      : { rows: [] }
    // No setting saved yet: all four take turns, as the receptionist does (voice/call.js).
    return { mode: s?.mode ?? 'turns', voice: s?.voice ?? 'helena', rotation: s?.rotation ?? VOICE_CHOICES.map((v) => v.key), choices: VOICE_CHOICES.map(({ key, name, description }) => ({ key, name, description })) }
  })

  app.put('/api/admin/voice/settings', { config: { access: ['admin'] } }, async (request, reply) => {
    if (!businessId) return sendError(reply, 503)
    const keys = VOICE_CHOICES.map((v) => v.key)
    const { mode, voice, rotation = [] } = request.body ?? {}
    const picked = Array.isArray(rotation) ? [...new Set(rotation)].filter((k) => keys.includes(k)) : []
    const fieldErrors = {}
    if (!['one', 'turns'].includes(mode)) fieldErrors.mode = ['Choose one voice or take turns.']
    if (!keys.includes(voice)) fieldErrors.voice = ['Choose a voice.']
    if (mode === 'turns' && picked.length < 2) fieldErrors.rotation = ['Tick at least two voices to take turns.']
    if (Object.keys(fieldErrors).length) return sendError(reply, 422, { fieldErrors })
    // Keep the order the voices are listed in, whatever order they were ticked.
    const ordered = keys.filter((k) => picked.includes(k))
    await app.db.transaction(async (tx) => {
      await tx.query(
        `insert into receptionist_settings (business_id, mode, voice, rotation, next_turn, updated_by, updated_at)
         values ($1, $2, $3, $4, 0, $5, now())
         on conflict (business_id) do update set mode = excluded.mode, voice = excluded.voice, rotation = excluded.rotation,
           next_turn = 0, updated_by = excluded.updated_by, updated_at = now()`,
        [businessId, mode, voice, ordered, request.user.id],
      )
      await tx.query(
        `insert into activity_log (tenant_id, business_id, actor_id, action, entity_type, entity_id, details)
         select b.tenant_id, b.id, $2, 'receptionist.voice_changed', 'business', b.id, $3 from businesses b where b.id = $1`,
        [businessId, request.user.id, JSON.stringify({ mode, voice, rotation: ordered })],
      )
    })
    return { mode, voice, rotation: ordered }
  })

  // A short sample of a voice, made by Deepgram once and kept in memory. Admins only.
  app.get('/api/admin/voice/samples/:voice', { config: { access: ['admin'] } }, async (request, reply) => {
    if (!receptionist) return sendError(reply, 503, { message: 'The voice agent is off. Set DEEPGRAM_API_KEY, then restart the API.' })
    if (!VOICE_CHOICES.some((v) => v.key === request.params.voice)) return sendError(reply, 404)
    const audio = await receptionist.voiceSample(request.params.voice).catch(() => null)
    if (!audio) return sendError(reply, 502, { message: 'Deepgram did not return the sample. Try again.' })
    return reply.type('audio/mpeg').header('cache-control', 'private, max-age=86400').send(audio)
  })
}

// Estimates only, in USD per started minute (Dec 2026 list prices): Deepgram Voice Agent with
// its own AI models, and Twilio receiving a call on a Canadian local number. Test calls use no Twilio.
export const COST_PER_MINUTE_USD = Object.freeze({ deepgram: 0.075, twilio: 0.0085 })
const costOf = (seconds, test) => {
  const minutes = Math.ceil((seconds ?? 0) / 60)
  return Math.round(minutes * (COST_PER_MINUTE_USD.deepgram + (test ? 0 : COST_PER_MINUTE_USD.twilio)) * 1000) / 1000
}
const maskPhone = (p) => (p ? `•••• ${String(p).replace(/\D/g, '').slice(-4)}` : null)
