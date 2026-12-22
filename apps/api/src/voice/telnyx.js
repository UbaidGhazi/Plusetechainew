import { createPublicKey, verify } from 'node:crypto'
import { afterStream, twiml, xml } from './twilio.js'

// Telnyx for the AI receptionist: the same "phone" as createTwilioPhone (voice/twilio.js), over TeXML,
// Telnyx's version of TwiML. What differs from Twilio:
//   - webhooks are signed with Ed25519 (Telnyx's key pair), not with our auth token
//   - the stream must be told to carry raw μ-law both ways (its defaults are the call's codec and MP3)
//   - a live call is changed under the AccountSid that Telnyx sends with each webhook

const MAX_AGE_MS = 5 * 60_000
const ED25519_SPKI = Buffer.from('302a300506032b6570032100', 'hex') // DER header for a raw 32-byte key

/** The public key as the Telnyx portal shows it (base64 of 32 bytes). Throws when it is not one. */
export function telnyxPublicKey(base64) {
  const raw = Buffer.from(String(base64 ?? ''), 'base64')
  if (raw.length !== 32) throw new Error('TELNYX_PUBLIC_KEY is not a Telnyx public key (Keys & Credentials > Public Key).')
  return createPublicKey({ key: Buffer.concat([ED25519_SPKI, raw]), format: 'der', type: 'spki' })
}

/** Telnyx signs "<timestamp>|<raw body>"; requests more than five minutes old are refused. */
export function validTelnyxSignature(key, { timestamp, signature, rawBody = '', now = Date.now() }) {
  if (!signature || !/^\d+$/.test(String(timestamp ?? ''))) return false
  if (Math.abs(now - Number(timestamp) * 1000) > MAX_AGE_MS) return false
  return verify(null, Buffer.from(`${timestamp}|${rawBody}`), key, Buffer.from(String(signature), 'base64'))
}

export const texml = {
  ...twiml,
  /**
   * The token goes in the URL and as a <Parameter>: Telnyx does not document under which name
   * parameters arrive. Without reconnect, a dropped stream goes on to afterStream, as on Twilio.
   */
  stream: (wssUrl, token, droppedUrl) =>
    `<?xml version="1.0" encoding="UTF-8"?><Response><Connect><Stream url="${xml(`${wssUrl}?token=${encodeURIComponent(token)}`)}" codec="PCMU" bidirectionalMode="rtp" bidirectionalCodec="PCMU" enableReconnect="false"><Parameter name="token" value="${xml(token)}"/></Stream></Connect>${afterStream(droppedUrl)}</Response>`,
  /** On Telnyx the document a staff member hears may only hold <Gather> and <Hangup>. */
  briefing: (reason) => twiml.briefing(reason).replace('<Say>', '<Gather numDigits="1" timeout="1"><Say>').replace('</Say>', '</Say></Gather>'),
}

export function createTelnyxPhone({ apiKey, publicKey, phone = null, fetchImpl = fetch }) {
  const key = telnyxPublicKey(publicKey)
  return {
    name: 'telnyx',
    number: phone,
    xml: texml,
    validRequest: ({ headers, rawBody, now }) =>
      validTelnyxSignature(key, { timestamp: headers['telnyx-timestamp'], signature: headers['telnyx-signature-ed25519'], rawBody, now }),
    async updateCall({ callSid, accountSid }, texmlText) {
      const res = await fetchImpl(`https://api.telnyx.com/v2/texml/Accounts/${encodeURIComponent(accountSid)}/Calls/${encodeURIComponent(callSid)}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ Texml: texmlText }).toString(),
        signal: AbortSignal.timeout(8_000),
      })
      if (!res.ok) throw Object.assign(new Error(`telnyx ${res.status}`), { status: res.status })
    },
  }
}
