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
