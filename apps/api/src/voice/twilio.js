import { createHmac, timingSafeEqual } from 'node:crypto'

// Twilio for the AI receptionist (docs/ai-receptionist-plan.md, step 5): request signatures, call
// control over the REST API, TwiML, and the short signed token that lets a media stream in.

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a))
  const y = Buffer.from(String(b))
  return x.length === y.length && timingSafeEqual(x, y)
}

/**
 * Twilio's X-Twilio-Signature: HMAC-SHA1 (key = auth token) of the full URL Twilio called, followed by
 * every POST parameter name and value, sorted by name; base64.
 */
export function twilioSignature(authToken, url, params = {}) {
  const data = Object.keys(params).sort().reduce((acc, k) => acc + k + params[k], url)
  return createHmac('sha1', authToken).update(data, 'utf8').digest('base64')
}

export const validTwilioSignature = (authToken, url, params, signature) => Boolean(signature) && safeEqual(twilioSignature(authToken, url, params), signature)

export const xml = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c])

export const BUSY = 'Thanks for calling Deskavo. We cannot take more calls from this number right now. Please try again later, or visit deskavo dot C A.'
export const SORRY = 'Sorry, our assistant is having trouble right now. Please call again later, or visit deskavo dot C A.'

/** What follows a stream that ends unexpectedly: back to the agent (droppedUrl), or the apology. */
export const afterStream = (droppedUrl) => (droppedUrl ? `<Redirect method="POST">${xml(droppedUrl)}</Redirect>` : `<Say>${xml(SORRY)}</Say>`)

export const twiml = {
  /** Connect the call to the voice bridge. If the stream ends unexpectedly, afterStream runs. */
  stream: (wssUrl, token, droppedUrl) =>
    `<?xml version="1.0" encoding="UTF-8"?><Response><Connect><Stream url="${xml(wssUrl)}"><Parameter name="token" value="${xml(token)}"/></Stream></Connect>${afterStream(droppedUrl)}</Response>`,
  /**
   * Ring the team for up to 20 seconds; Twilio then posts the result to actionUrl. briefingUrl is
   * played to the staff member when they answer, before the caller is connected.
   */
  dial: (number, actionUrl, callerId, briefingUrl) =>
    `<?xml version="1.0" encoding="UTF-8"?><Response><Dial timeout="20" action="${xml(actionUrl)}" method="POST"${callerId ? ` callerId="${xml(callerId)}"` : ''}><Number${briefingUrl ? ` url="${xml(briefingUrl)}" method="POST"` : ''}>${xml(number)}</Number></Dial></Response>`,
  /**
   * What the staff member hears first: why the caller wants a person. Only a 1 connects them, so a
   * voicemail that picks up never counts as answered. Only <Gather> and <Hangup>: Telnyx allows no more here.
   */
  briefing: (reason, acceptUrl) =>
    `<?xml version="1.0" encoding="UTF-8"?><Response><Gather numDigits="1" timeout="6" action="${xml(acceptUrl)}" method="POST"><Say>Deskavo A I call.${reason ? ` The caller wants: ${xml(reason)}.` : ''} Press 1 to take the call.</Say></Gather><Hangup/></Response>`,
  sayAndHangUp: (text) => `<?xml version="1.0" encoding="UTF-8"?><Response><Say>${xml(text)}</Say><Hangup/></Response>`,
  /** Nothing more to play: the two sides are connected. */
  connect: () => '<?xml version="1.0" encoding="UTF-8"?><Response></Response>',
  hangUp: () => '<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>',
}

/** Twilio's REST API, only what the receptionist needs: change what a live call is doing. */
export function createTwilioClient({ accountSid, authToken, fetchImpl = fetch }) {
  const auth = `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`
  return {
    async updateCall(callSid, twimlText) {
      const res = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Calls/${encodeURIComponent(callSid)}.json`, {
        method: 'POST',
        headers: { Authorization: auth, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ Twiml: twimlText }).toString(),
        signal: AbortSignal.timeout(8_000),
      })
      if (!res.ok) throw Object.assign(new Error(`twilio ${res.status}`), { status: res.status })
    },
  }
}

/** Twilio as the receptionist's phone. Telnyx has the same shape (voice/telnyx.js). */
export function createTwilioPhone(config) {
  const client = createTwilioClient(config)
  return {
    name: 'twilio',
    number: config.phone ?? null,
    xml: twiml,
    validRequest: ({ url, body, headers }) => validTwilioSignature(config.authToken, url, body, headers['x-twilio-signature']),
    updateCall: ({ callSid }, twimlText) => client.updateCall(callSid, twimlText),
  }
}

/**
 * A signed token for one call: { c: callSid, f: caller number, r: resume, t: test call, a: Telnyx account }.
 * Twilio carries it into the media stream as a <Parameter>, so only streams the API started get in.
 */
export function signCallToken(secret, payload, { now = Date.now(), ttlMs = 2 * 60_000 } = {}) {
  const body = Buffer.from(JSON.stringify({ ...payload, e: now + ttlMs })).toString('base64url')
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`
}

export function verifyCallToken(secret, token, { now = Date.now() } = {}) {
  const [body, mac] = String(token ?? '').split('.')
  if (!body || !mac || !safeEqual(createHmac('sha256', secret).update(body).digest('base64url'), mac)) return null
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString())
    return payload.e > now ? payload : null
  } catch {
    return null
  }
}
