// The latest QR code for linking each WhatsApp number (plan Section 12, step 9). The gateway sends a
// new one about every 20 seconds until the number is linked; the owner sees it on the WhatsApp screen.
// Kept in memory only, never in the database or logs, and dropped once the number is linked.

/** WhatsApp stops accepting a QR code after about a minute. */
export const QR_TTL_MS = 60_000

export function createLinkCodes({ now = () => Date.now(), ttlMs = QR_TTL_MS } = {}) {
  const codes = new Map() // channel id -> { qr, at }
  return {
    set(channelId, qr) {
      codes.set(channelId, { qr, at: now() })
    },
    /** The current code, or null when there is none or it is too old to scan. */
    get(channelId) {
      const c = codes.get(channelId)
      if (!c) return null
      if (now() - c.at > ttlMs) {
        codes.delete(channelId)
        return null
      }
      return c
    },
    clear(channelId) {
      codes.delete(channelId)
    },
  }
}
