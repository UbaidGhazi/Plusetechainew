import { randomUUID } from 'node:crypto'
import { openDeepgramAgent } from '@pulse/voice'
import { createActionGraph, runAction } from './actions.js'
import { VOICE_CHOICES, greetingFor, knowledgeForCall, receptionistPrompt, receptionistSettings, voiceModel } from './receptionist.js'
import { createSummaryGraph } from './summary.js'
import { SORRY, createTwilioClient, signCallToken, twiml, verifyCallToken } from './twilio.js'

// The receptionist's side of each call (docs/ai-receptionist-plan.md): the hooks the voice bridge
// calls, and the TwiML the Twilio routes answer with.
//
// config: { deepgramKey, geminiKey, model?, voice?, secret, publicUrl?, twilio?: { accountSid, authToken, phone },
//           staffNumber?, summaryModel? }
// Phone numbers and transcripts never go to the logs.

export const STREAM_PATH = '/api/voice/stream'
const KNOWLEDGE_TTL_MS = 5 * 60_000
const TRANSFER_TOKEN_TTL_MS = 3 * 3600_000
export const CALLS_PER_HOUR = 5

export function createReceptionist({ db, knowledge, businessId, notifier = null, leadMailer = null, config, now = () => Date.now(), log = () => {}, openAgent = null }) {
  const twilio = config.twilio ? createTwilioClient(config.twilio) : null
  const actions = createActionGraph({ db, notifier, leadMailer, now })
  const summaries = createSummaryGraph({ db, model: config.summaryModel ?? null, notifier, leadMailer, log })
  const base = (config.publicUrl ?? '').replace(/\/$/, '')
  const streamUrl = base ? `${base.replace(/^http/, 'ws')}${STREAM_PATH}` : null
  let cached = { at: 0, text: '' }
  const samples = new Map() // voice key -> MP3 of the greeting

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

  const hooks = {
    async start({ callSid, parameters }) {
      const payload = verifyCallToken(config.secret, parameters?.token, { now: now() })
      if (!payload) return null
      if (!payload.t && payload.c !== callSid) return null // a token for another call
      const { rows: [b] } = await db.query('select hours, time_zone as "timeZone" from businesses where id = $1', [businessId])
      if (!b) return null
      const prompt = receptionistPrompt({ knowledge: await knowledgeText(), hours: b.hours, timeZone: b.timeZone, now: new Date(now()) })
      const voice = await pickVoice(payload.v)
      return {
        settings: receptionistSettings({ prompt, greeting: greetingFor(payload.r), geminiKey: config.geminiKey, model: config.model, voice: voiceModel(voice) ?? config.voice }),
        context: {
          callSid: payload.c,
          voice,
          businessId,
          from: payload.f ?? null,
          test: Boolean(payload.t),
          timeZone: b.timeZone,
          hours: b.hours,
          canTransfer: Boolean(twilio && config.staffNumber && base),
          startedAt: now(),
          memory: {},
        },
      }
    },
    functionCall: ({ name, args, context }) => runAction(actions, { name, args, call: context }),
    async hangup(context) {
      if (!context.test) await twilio?.updateCall(context.callSid, twiml.hangUp())
    },
    async transfer(context) {
      const action = `${base}/api/voice/twilio/transfer-result?token=${encodeURIComponent(token({ c: context.callSid, f: context.from, v: context.voice ?? undefined }, TRANSFER_TOKEN_TTL_MS))}`
      // The staff member hears why the caller wants a person before being connected.
      const briefing = `${base}/api/voice/twilio/briefing?token=${encodeURIComponent(token({ c: context.callSid, w: context.memory.transferReason ?? null }, TRANSFER_TOKEN_TTL_MS))}`
      await twilio.updateCall(context.callSid, twiml.dial(config.staffNumber, action, config.twilio.phone, briefing))
    },
    async failed(context) {
      if (!context.test) await twilio?.updateCall(context.callSid, twiml.sayAndHangUp(SORRY)).catch(() => {})
    },
    async ended({ context, transcript, reason }) {
      await summaries.invoke({ call: context, transcript, reason, endedAt: now() })
    },
  }

  return {
    hooks,
    openAgent: openAgent ?? config.openAgent ?? (() => openDeepgramAgent(config.deepgramKey)),
    canTakeCalls: Boolean(twilio && streamUrl),
    authToken: config.twilio?.authToken ?? null,
    publicUrl: base,
    /** TwiML for a new call (or a caller coming back after an unanswered transfer). */
    streamTwiml: ({ callSid, from, resume, voice }) =>
      twiml.stream(streamUrl, token({ c: callSid, f: from ?? null, ...(resume ? { r: resume } : {}), ...(voice ? { v: voice } : {}) })),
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
        body: JSON.stringify({ text: greetingFor() }),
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
