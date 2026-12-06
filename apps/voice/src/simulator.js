import { ATTEMPT_HEADER, SIGNATURE_HEADER, signEvent } from './signing.js'

// Simulated voice provider (plan Section 9: "simulated provider first; real number only after
// approval"). It plays the part a telephony provider's adapter will play later:
//   - turns caller activity into Pulse events with stable ids, and signs each body
//   - delivers them to the API, retrying the same event id when delivery fails
//   - carries out the actions the API answers with (say, gather, voicemail, hangup)
//   - reports its own measure of AI session seconds, for reconciliation
// No audio is recorded. A real provider adapter must keep the same event shapes.
//
// deliver(body, headers) -> Promise<{ status, json }>, e.g. a fetch to /api/voice/events, or
// app.inject in tests.

export const MAX_DELIVERY_ATTEMPTS = 3

export function createVoiceSimulator({ secret, deliver, now = () => Date.now(), onDeliveryFailed = () => {} }) {
  let callN = 0
  const failedDeliveries = []

  async function send(event) {
    const body = JSON.stringify(event)
    let last
    for (let attempt = 1; attempt <= MAX_DELIVERY_ATTEMPTS; attempt++) {
      try {
        last = await deliver(body, {
          'content-type': 'application/json',
          [SIGNATURE_HEADER]: signEvent(secret, body, { now: now() }),
          [ATTEMPT_HEADER]: String(attempt),
        })
        if (last.status < 500) return last
      } catch (err) {
        last = { status: 0, error: err }
      }
    }
    // Retries used up: alert, as a real provider's failed-delivery webhook or email would.
    const failure = { eventId: event.id, type: event.type, callId: event.callId, status: last?.status ?? 0 }
    failedDeliveries.push(failure)
    onDeliveryFailed(failure)
    return last
  }

  /** Starts an inbound call to `to`. Returns a call handle; `heard` collects what the caller heard. */
  async function call(to, { callId = `sim-call-${Date.now().toString(36)}-${++callN}` } = {}) {
    let eventN = 0
    let aiStartedAt = null
    let aiEndedAt = null
    const handle = {
      callId,
      heard: [],
      actions: [],
      ended: false,
      voicemail: null,
      aiSecondsLeft: null,
      last: null,
    }

    const apply = (res) => {
      handle.last = res
      const body = res?.json ?? null
      if (!body?.actions) return res
      handle.aiSecondsLeft = body.aiSecondsLeft
      if (body.aiSecondsLeft != null && aiStartedAt == null) aiStartedAt = now()
      for (const action of body.actions) {
        handle.actions.push(action)
        if (action.type === 'say') handle.heard.push(action.text)
        if (action.type === 'voicemail') handle.voicemail = action.destination
        if (action.type === 'voicemail' || action.type === 'hangup') {
          handle.ended = true
          if (aiStartedAt != null && aiEndedAt == null) aiEndedAt = now()
        }
      }
      return res
    }

    /** Sends an event for this call. `id` may be given to replay an earlier event. */
    handle.event = async (type, extra = {}, { id } = {}) => {
      const event = { id: id ?? `${callId}:${++eventN}`, type, callId, ...extra }
      handle.lastEvent = event
      return apply(await send(event))
    }
    handle.press = (digits) => handle.event('call.input', { input: String(digits) })
    handle.say = (speech) => handle.event('call.input', { input: speech })
    handle.silence = () => handle.event('call.input', { input: '' })
    /** The provider's AI service failed mid-call (outage, timeout). */
    handle.fail = (reason = 'provider_timeout') => handle.event('session.failed', { reason })
    handle.hangUp = async () => {
      if (aiStartedAt != null && aiEndedAt == null) aiEndedAt = now()
      handle.ended = true
      return handle.event('call.ended')
    }
    /** The provider's own measure of AI session seconds (null before an AI session ran). */
    handle.providerSeconds = () => (aiStartedAt == null ? null : Math.round(((aiEndedAt ?? now()) - aiStartedAt) / 1000))
    handle.reportUsage = (seconds = handle.providerSeconds()) => handle.event('usage.reported', { seconds: seconds ?? 0 })

    await handle.event('call.started', { to })
    return handle
  }

  return { name: 'simulated', call, send, failedDeliveries }
}
