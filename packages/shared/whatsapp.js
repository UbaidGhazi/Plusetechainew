import { z } from 'zod'

// WhatsApp click-to-chat link (plan Section 10, handoff page 3). Pure JS so it can be tested and
// reused; scripts/whatsapp-link.js turns it into a QR code locally.
//
// The WhatsApp number must be the client's own WhatsApp Business number. The handoff says not to
// assume it is the shared voice number, so a link for a known voice number is refused.

export const WHATSAPP_PREFILL_MAX = 300

/** Digits in international format without "+" or leading zeros: "+1 (555) 010-0200" -> "15550100200". */
export function whatsappDigits(number) {
  const digits = String(number ?? '').replace(/\D/g, '').replace(/^00/, '')
  return digits
}

/**
 * https://wa.me/<digits>?text=<prefilled message>. Throws a readable Error when the number is not
 * a full international number or is one of the voice numbers given.
 */
export function clickToChatLink(number, { text = '', voiceNumbers = [] } = {}) {
  const digits = whatsappDigits(number)
  if (!/^[1-9]\d{7,14}$/.test(digits)) {
    throw new Error('Use the full international number with country code, e.g. +1 555 010 0200.')
  }
  if (voiceNumbers.some((v) => whatsappDigits(v) === digits)) {
    throw new Error('That is a voice receptionist number. Use the client’s own WhatsApp Business number.')
  }
  const message = String(text).trim()
  if (message.length > WHATSAPP_PREFILL_MAX) throw new Error(`Keep the prefilled message under ${WHATSAPP_PREFILL_MAX} characters.`)
  return `https://wa.me/${digits}${message ? `?text=${encodeURIComponent(message)}` : ''}`
}

// ---- WhatsApp agent (plan Section 12) ----

/** A new conversation starts after this many hours of quiet; each one counts once against the plan. */
export const WA_CONVERSATION_GAP_HOURS = 24
/** AI replies per conversation; after that staff take over. */
export const WA_MAX_AI_REPLIES = 10
/** Staff wrote from the business phone: the agent stays quiet in that chat this long. */
export const WA_TAKEOVER_MINUTES = 60
/** Longest voice note the agent listens to. */
export const WA_VOICE_MAX_SECONDS = 120
export const WA_LINK_STATUSES = Object.freeze(['connected', 'reconnecting', 'needs_relink'])

const waDigits = z.string().regex(/^[0-9]{7,15}$/)
const waPart = z.object({
  id: z.string().min(1).max(200),
  kind: z.enum(['text', 'voice', 'other']),
  text: z.string().max(4000).optional(),
  seconds: z.number().int().min(0).max(36_000).nullable().optional(),
  mime: z.string().max(100).optional(),
  audio: z.string().max(4_000_000).optional(), // base64 voice note, never stored
})

/** What the WhatsApp gateway posts to /api/whatsapp/events (signed). */
export const whatsappEventSchema = z.discriminatedUnion('type', [
  z.object({
    id: z.string().min(1).max(100),
    type: z.literal('message'),
    channelNumber: waDigits,
    from: waDigits,
    name: z.string().trim().max(100).nullable().optional(),
    at: z.iso.datetime(),
    parts: z.array(waPart).min(1).max(30),
  }),
  z.object({ id: z.string().min(1).max(100), type: z.literal('staff_message'), channelNumber: waDigits, to: waDigits, at: z.iso.datetime() }),
  z.object({ id: z.string().min(1).max(100), type: z.literal('connection'), channelNumber: waDigits, status: z.enum(WA_LINK_STATUSES), at: z.iso.datetime() }),
  // A QR code to link the number (step 9): shown to the business owner in the dashboard, never stored.
  z.object({ id: z.string().min(1).max(100), type: z.literal('qr'), channelNumber: waDigits, qr: z.string().min(1).max(2000), at: z.iso.datetime() }),
])

/** Admin: add a WhatsApp number to a business (plan Section 12, step 8). */
export const whatsappChannelCreateSchema = z.object({
  phoneNumber: z
    .string()
    .trim()
    .transform((v) => v.replace(/[\s().-]/g, '').replace(/^\+/, ''))
    .pipe(z.string().regex(/^[1-9][0-9]{6,14}$/, 'Enter the WhatsApp number with its country code, like +1 902 555 0100.')),
  // Conversations a month (one per customer per 24 hours). Null: no cap.
  monthlyLimit: z.number().int().min(0, 'Enter 0 or more.').max(100_000).nullable().default(300),
})
