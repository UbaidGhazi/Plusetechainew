import { randomUUID } from 'node:crypto'
import { callbackNumber } from '@pulse/shared'
import { openDeepgramAgent } from '@pulse/voice'
import { createActionGraph, runAction } from './actions.js'
import { DEFAULT_VOICE, VOICE_CHOICES, agentName, greetingFor, knowledgeForCall, receptionistPrompt, receptionistSettings, voiceModel } from './receptionist.js'
import { createSummaryGraph } from './summary.js'
import { createTelnyxPhone } from './telnyx.js'
import { SORRY, createTwilioPhone, signCallToken, verifyCallToken } from './twilio.js'

// The receptionist's side of each call (docs/ai-receptionist-plan.md): the hooks the voice bridge
// calls, and the TwiML the phone routes answer with. The phone is Telnyx or Twilio.
//
// config: { deepgramKey, model?, voice?, secret, publicUrl?, telnyx?: { apiKey, publicKey, phone },
//           twilio?: { accountSid, authToken, phone },
//           staffNumber?, summaryModel? }
// Phone numbers and transcripts never go to the logs.

export const STREAM_PATH = '/api/voice/stream'
const KNOWLEDGE_TTL_MS = 5 * 60_000
const TRANSFER_TOKEN_TTL_MS = 3 * 3600_000
const LIVE_TTL_MS = 2 * 60_000
export const CALLS_PER_HOUR = 5

export function createReceptionist({ db, knowledge, businessId, notifier = null, leadMailer = null, config, now = () => Date.now(), log = () => {}, openAgent = null }) {
  const phone = config.telnyx ? createTelnyxPhone(config.telnyx) : config.twilio ? createTwilioPhone(config.twilio) : null
  const actions = createActionGraph({ db, notifier, leadMailer, now })
  const summaries = createSummaryGraph({ db, model: config.summaryModel ?? null, notifier, leadMailer, log })
  const base = (config.publicUrl ?? '').replace(/\/$/, '')
  const streamUrl = base ? `${base.replace(/^http/, 'ws')}${STREAM_PATH}` : null
  let cached = { at: 0, text: '' }
  const samples = new Map() // voice key -> MP3 of the greeting
  const live = new Map() // call sid -> { transcript, voice }, so a dropped call can carry on (memory only)
  const taken = new Map() // call sid -> when it can be forgotten: a person pressed 1 to take the transfer
  const used = new Map() // Telnyx stream token -> when it can be forgotten

  /** Telnyx's stream does not name the call as its webhooks do, so its token works only once instead. */
  function firstUse(streamToken, expiresAt) {
    for (const [t, at] of used) if (at < now()) used.delete(t)
    if (used.has(streamToken)) return false
    used.set(streamToken, expiresAt)
    return true
  }

  async function knowledgeText() {
    if (now() - cached.at < KNOWLEDGE_TTL_MS) return cached.text
    const live = await knowledge.published(businessId)
    const passages = live ? await knowledge.passages(businessId, live.version) : []
    cached = { at: now(), text: knowledgeForCall(passages) }
    return cached.text
  }

  const token = (payload, ttlMs) => signCallToken(config.secret, payload, { now: now(), ...(ttlMs ? { ttlMs } : {}) })

  /**
   * The voice for this call (a VOICE_CHOICES key), or null for VOICE_AGENT_VOICE / Helena.
   * A caller back from an unanswered transfer keeps their voice (carried in the token). In "take
   * turns" mode one update hands out the next voice, so two calls at once never get the same turn.
   */
  async function pickVoice(carried) {
    if (carried && voiceModel(carried)) return carried
    // Until an admin saves a setting, all four voices take turns (Helena first).
    await db.query(
      `insert into receptionist_settings (business_id, mode, voice, rotation) values ($1, 'turns', 'helena', $2)
       on conflict (business_id) do nothing`,
      [businessId, VOICE_CHOICES.map((v) => v.key)],
    )
    const { rows: [turn] } = await db.query(
      `update receptionist_settings set next_turn = next_turn + 1
        where business_id = $1 and mode = 'turns' and cardinality(rotation) > 0
        returning rotation[((next_turn - 1) % cardinality(rotation)) + 1] as voice`,
      [businessId],
    )
    if (turn) return turn.voice
    const { rows: [one] } = await db.query(`select voice from receptionist_settings where business_id = $1`, [businessId])
    return one?.voice ?? null
  }

  const streamTwiml = ({ callSid, accountSid, from, resume, voice }) => {
    const about = { c: callSid, f: from ?? null, ...(voice ? { v: voice } : {}) }
    const dropped = resume === 'dropped' ? null : `${base}/api/voice/${phone.name}/dropped?token=${encodeURIComponent(token(about, TRANSFER_TOKEN_TTL_MS))}`
    return phone.xml.stream(streamUrl, token({ ...about, ...(phone.name === 'telnyx' ? { a: accountSid } : {}), ...(resume ? { r: resume } : {}) }), dropped)
  }

  const hooks = {
    async start({ callSid, parameters, transcript = [] }) {
      const payload = verifyCallToken(config.secret, parameters?.token, { now: now() })
      if (!payload) return null
      if (payload.a ? !firstUse(parameters.token, payload.e) : !payload.t && payload.c !== callSid) return null // a token for another call
      const { rows: [b] } = await db.query('select hours, time_zone as "timeZone" from businesses where id = $1', [businessId])
      if (!b) return null
      const dropped = payload.r === 'dropped' ? live.get(payload.c) : null
      const soFar = (dropped?.transcript ?? []).slice(-40)
      const voice = await pickVoice(payload.v ?? dropped?.voice)
      const model = voiceModel(voice) ?? config.voice ?? DEFAULT_VOICE
      const name = agentName(model)
      live.set(payload.c, { transcript, voice })
      transcript.push(...soFar)
      const prompt = receptionistPrompt({ name, seesNumber: Boolean(callbackNumber(payload.f)), knowledge: await knowledgeText(), hours: b.hours, timeZone: b.timeZone, now: new Date(now()), soFar })
      return {
        settings: receptionistSettings({ prompt, greeting: greetingFor(payload.r, name), model: config.model, voice: model }),
        context: {
          callSid: payload.c,
          accountSid: payload.a ?? null,
          voice,
          businessId,
          from: payload.f ?? null,
          test: Boolean(payload.t),
          secondTry: payload.r === 'dropped',
          timeZone: b.timeZone,
          hours: b.hours,
          canTransfer: Boolean(phone && config.staffNumber && base),
          startedAt: now(),
          memory: {},
        },
      }
    },
    functionCall: ({ name, args, context }) => runAction(actions, { name, args, call: context }),
    async hangup(context) {
      if (!context.test) await phone?.updateCall(context, phone.xml.hangUp())
    },
    async transfer(context) {
      const action = `${base}/api/voice/${phone.name}/transfer-result?token=${encodeURIComponent(token({ c: context.callSid, f: context.from, v: context.voice ?? undefined }, TRANSFER_TOKEN_TTL_MS))}`
      // The staff member hears why the caller wants a person before being connected.
      const briefing = `${base}/api/voice/${phone.name}/briefing?token=${encodeURIComponent(token({ c: context.callSid, w: context.memory.transferReason ?? null }, TRANSFER_TOKEN_TTL_MS))}`
      taken.delete(context.callSid)
      await phone.updateCall(context, phone.xml.dial(config.staffNumber, action, phone.number, briefing))
    },
    async failed(context) {
      if (context.test) return
      // Once per call the caller is put back through to a fresh agent; after that, the apology.
      const next = context.secondTry ? phone?.xml.sayAndHangUp(SORRY) : streamTwiml({ ...context, resume: 'dropped' })
      await phone?.updateCall(context, next).catch((err) => log(`voice: could not reach the caller after a failure (${err?.status ?? err?.name})`))
    },
    async ended({ context, transcript, reason }) {
      setTimeout(() => live.get(context.callSid)?.transcript.length === transcript.length && live.delete(context.callSid), LIVE_TTL_MS).unref()
      await summaries.invoke({ call: context, transcript, reason, endedAt: now() })
    },
  }

  return {
    hooks,
    openAgent: openAgent ?? config.openAgent ?? (() => openDeepgramAgent(config.deepgramKey)),
    canTakeCalls: Boolean(phone && streamUrl),
    phone,
    validRequest: (request) => phone.validRequest({ ...request, now: now() }),
    publicUrl: base,
    /** TwiML for a new call (or a caller coming back after an unanswered transfer). */
    streamTwiml,
    /** TwiML for the staff member who picks up: the reason, then "press 1". */
    briefingTwiml: ({ c, w }) => phone.xml.briefing(w, `${base}/api/voice/${phone.name}/accept?token=${encodeURIComponent(token({ c }, TRANSFER_TOKEN_TTL_MS))}`),
    /** The staff member pressed 1. */
    take(callSid) {
      for (const [sid, at] of taken) if (at < now()) taken.delete(sid)
      taken.set(callSid, now() + TRANSFER_TOKEN_TTL_MS)
    },
    wasTaken: (callSid) => taken.has(callSid),
    verifyToken: (t) => verifyCallToken(config.secret, t, { now: now() }),
    /**
     * Whether a call from this number is taken: not on VOICE_BLOCKED_NUMBERS, and at most
     * CALLS_PER_HOUR calls from it in the last hour (stops a robocall from running up minutes).
     */
    async callAllowed(from) {
      const digits = String(from ?? '').replace(/[^\d+]/g, '')
      if (!digits) return true
      if ((config.blockedNumbers ?? []).some((n) => n.replace(/\D/g, '') === digits.replace(/\D/g, ''))) return false
      const { rows: [r] } = await db.query('select count(*)::int as n from receptionist_calls where caller_phone = $1 and started_at > $2', [digits, new Date(now() - 3600_000)])
      return r.n < CALLS_PER_HOUR
    },
    /** An MP3 of the voice saying the greeting, from Deepgram's text-to-speech; made once per voice. */
    async voiceSample(key) {
      if (samples.has(key)) return samples.get(key)
      const res = await (config.fetch ?? fetch)(`https://api.deepgram.com/v1/speak?model=${encodeURIComponent(voiceModel(key))}&encoding=mp3`, {
        method: 'POST',
        headers: { Authorization: `Token ${config.deepgramKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: greetingFor(null, agentName(voiceModel(key))) }),
        signal: AbortSignal.timeout(15_000),
      })
      if (!res.ok) throw Object.assign(new Error(`deepgram ${res.status}`), { status: res.status })
      const audio = Buffer.from(await res.arrayBuffer())
      samples.set(key, audio)
      return audio
    },
    /** A one-off token for the admin's browser test phone. */
    testToken: () => token({ c: `test-${randomUUID()}`, t: 1 }),
  }
}
