import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import makeWASocket, {
  Browsers,
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  isJidBroadcast,
  isJidGroup,
  isJidNewsletter,
  isJidStatusBroadcast,
  isLidUser,
  useMultiFileAuthState,
} from 'baileys'
import pino from 'pino'
import { digitsOf } from './gateway.js'

// Baileys transport (plan Section 12, step 1): links one WhatsApp number like WhatsApp Web and turns
// what happens on it into gateway calls. Unofficial: WhatsApp can ban a number that uses it, so test
// builds run on a spare number with an allowlist, reply only (never the first message) and type
// at a human pace.
//
// The link files are kept in `authDir`, outside the repo and OneDrive (checked in config.js).
// When WhatsApp logs the device out, the files are removed and a new QR code is shown.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Typing time for a reply: about 1 to 3 seconds, a little longer for longer text. */
export const typingMs = (text) => Math.min(3_000, 900 + String(text).length * 12)

/** The customer's phone-number jid. Newer WhatsApp hides it behind a LID; Baileys gives the alternative. */
export function customerJid(key) {
  const candidates = [key.remoteJidAlt, key.senderPn, key.remoteJid]
  return candidates.find((j) => j && !isLidUser(j)) ?? key.remoteJid
}

/** What a Baileys message is, in gateway terms. */
export function toGatewayMessage(m, sock) {
  const key = m.key ?? {}
  const chat = key.remoteJid
  if (!chat || !m.message) return null
  const c = m.message.ephemeralMessage?.message ?? m.message.viewOnceMessageV2?.message ?? m.message
  const text = c.conversation ?? c.extendedTextMessage?.text ?? null
  const audio = c.audioMessage
  const base = {
    id: key.id,
    chat,
    from: customerJid(key),
    name: m.pushName ?? null,
    fromMe: !!key.fromMe,
    isGroup: isJidGroup(chat),
    isBroadcast: isJidBroadcast(chat) || isJidStatusBroadcast(chat) || isJidNewsletter(chat),
  }
  if (text) return { ...base, kind: 'text', text }
  if (audio) {
    return {
      ...base,
      kind: 'voice',
      seconds: audio.seconds ?? null,
      loadAudio: async () => ({
        mime: audio.mimetype ?? 'audio/ogg; codecs=opus',
        data: await downloadMediaMessage(m, 'buffer', {}, { logger: sock.logger, reuploadRequest: sock.updateMediaMessage }),
      }),
    }
  }
  return { ...base, kind: 'other' }
}

/** Messages that arrived while the gateway was off are still answered when this recent. */
const MISSED_MS = 10 * 60_000

export async function startBaileys({ gateway, authDir, expectNumber, onQr = () => {}, log = () => {} }) {
  const logger = pino({ level: 'silent' })
  let stopped = false
  let sock
  let retry = 0

  const transport = {
    async send(chat, text) {
      await sock.presenceSubscribe(chat).catch(() => {})
      await sock.sendPresenceUpdate('composing', chat).catch(() => {})
      await sleep(typingMs(text))
      await sock.sendPresenceUpdate('paused', chat).catch(() => {})
      const sent = await sock.sendMessage(chat, { text })
      return sent?.key?.id ?? null
    },
  }
  gateway.setTransport(transport)

  async function connect() {
    const { state, saveCreds } = await useMultiFileAuthState(authDir)
    const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }))
    sock = makeWASocket({
      auth: state,
      logger,
      ...(version ? { version } : {}),
      browser: Browsers.windows('Deskavo'),
      markOnlineOnConnect: false,
      syncFullHistory: false,
    })
    sock.ev.on('creds.update', saveCreds)

    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      if (qr) {
        onQr(qr)
        await gateway.qr(qr).catch((err) => log('warn', 'QR code not sent to the dashboard', { error: err.message }))
      }
      if (connection === 'open') {
        retry = 0
        const linked = digitsOf(sock.user?.id?.split(':')[0])
        if (expectNumber && linked !== expectNumber) {
          // Someone scanned with another phone: unlink at once, so its messages never reach this business.
          log('error', 'a different WhatsApp number was linked; unlinking it', { expectedEnding: expectNumber.slice(-4), linkedEnding: linked.slice(-4) })
          await gateway.connection('needs_relink')
          await sock.logout().catch(() => {})
          return
        }
        log('info', 'WhatsApp linked', { numberEnding: linked.slice(-4) })
        await gateway.connection('connected')
      }
      if (connection === 'close') {
        const code = lastDisconnect?.error?.output?.statusCode
        if (code === DisconnectReason.loggedOut) {
          log('warn', 'WhatsApp logged this device out: scan a new QR code')
          await gateway.connection('needs_relink')
          await rm(join(authDir), { recursive: true, force: true })
        } else {
          await gateway.connection('reconnecting')
        }
        if (stopped) return
        retry += 1
        const wait = code === DisconnectReason.restartRequired ? 0 : Math.min(60_000, 2_000 * 2 ** Math.min(retry, 5))
        log('info', 'reconnecting', { inSeconds: Math.round(wait / 1000), code })
        setTimeout(() => connect().catch((err) => log('error', 'reconnect failed', { error: err.message })), wait)
      }
    })

    sock.ev.on('messages.upsert', ({ messages, type }) => {
      for (const m of messages) {
        // New messages are answered. Messages that arrived while the gateway was off come back as
        // 'append' on reconnect: only the last few minutes' are answered, never history.
        const ageMs = Date.now() - Number(m.messageTimestamp ?? 0) * 1000
        if (type !== 'notify' && !(type === 'append' && !m.key?.fromMe && ageMs < MISSED_MS)) {
          log('debug', 'older message skipped', { type, ageMinutes: Math.round(ageMs / 60_000) })
          continue
        }
        const msg = toGatewayMessage(m, sock)
        if (!msg) {
          // Usually a message WhatsApp could not decrypt for us (stub), or a reaction or receipt.
          log('debug', 'message without content', { type, stub: m.messageStubType ?? null, params: m.messageStubParameters?.[0] ?? null })
          continue
        }
        const result = gateway.receive(msg)
        // Last 4 digits only, and whether WhatsApp hid the number behind a LID (WA_DEBUG=1 to see).
        const k = m.key ?? {}
        if (result !== 'queued') log('debug', 'message not answered', { result, fromEnding: String(msg.from).split('@')[0].slice(-4), lid: isLidUser(msg.from), alt: Boolean(k.remoteJidAlt || k.senderPn) })
      }
    })
  }

  await connect()
  return {
    async stop() {
      stopped = true
      await gateway.drain()
      sock?.end(undefined)
    },
  }
}
