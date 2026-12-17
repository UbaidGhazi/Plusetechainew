// Signed gateway events (plan Section 12). The WhatsApp gateway signs the exact body it posts to the
// API, the same scheme as the voice provider events:
//   x-pulse-wa-signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">
// The secret (WHATSAPP_WEBHOOK_SECRET) lives only in server environment variables.

export { signEvent, verifySignature, SIGNATURE_TOLERANCE_SECONDS } from '@pulse/voice'

export const SIGNATURE_HEADER = 'x-pulse-wa-signature'
export const ATTEMPT_HEADER = 'x-pulse-wa-attempt'
