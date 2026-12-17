import { createHash } from 'node:crypto'
import { ATTEMPT_HEADER, SIGNATURE_HEADER, signEvent } from './signing.js'

// The WhatsApp gateway (plan Section 12, step 1). It sits between one linked WhatsApp number and the
// API, and makes no decisions about answers, plans or leads: those stay in the API.
//
//   transport (Baileys, or the simulator) -> receive() -> gate -> batch -> per-chat queue
//     -> signed event to the API (same event id on every retry) -> the API answers with actions
//     -> send each reply back through the transport
//
// gate    only one-to-one chats: groups, status updates, broadcasts and channels are ignored.
//         With an allowlist (test builds) only those numbers get through. A message id seen before
//         is ignored. Our own sent messages coming back are ignored; anything else sent from the
//         business phone itself is staff writing, which the API uses to pause the agent.
// batch   people often send several short messages in a row: wait `batchMs` after the last one
//         (at most `maxBatchMs` in all), then send them to the API as one turn.
// queue   one turn at a time per chat, so answers never overtake each other or get mixed up.
//         Different chats run side by side.
//
// Voice notes are passed on with a loader; the audio is downloaded only after the gate.

export const MAX_DELIVERY_ATTEMPTS = 3
const SEEN_LIMIT = 5_000

/** Digits only: "+1 (555) 010-0200" or "15550100200@s.whatsapp.net" -> "15550100200". */
export const digitsOf = (value) => String(value ?? '').split('@')[0].split(':')[0].replace(/\D/g, '')

/** A stable event id for a turn: the same messages always give the same id. */
export const turnId = (messageIds) => 'wa:' + createHash('sha256').update(messageIds.join('|')).digest('hex').slice(0, 32)

export function createGateway({
  secret,
  deliver,
  transport,
  allow = [],
  batchMs = 4_000,
  maxBatchMs = 12_000,
  now = () => Date.now(),
  log = () => {},
}) {
  if (!secret) throw new Error('WHATSAPP_WEBHOOK_SECRET is required.')
  const allowed = new Set(allow.map(digitsOf).filter(Boolean))
  const seen = new Set()
  const ours = new Set() // ids of messages this gateway sent
  const batches = new Map() // chat -> { from, name, parts, timer, started }
  const queues = new Map() // chat -> promise of the turn in progress
  let channelNumber = null

  const remember = (set, id) => {
    set.add(id)
    if (set.size > SEEN_LIMIT) set.delete(set.values().next().value)
  }

  async function post(event) {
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
    log('warn', 'event not delivered', { id: event.id, type: event.type, status: last?.status })
    return last
  }

  async function act(chat, response) {
    for (const action of response?.json?.actions ?? []) {
      if (action.type !== 'send' || !action.text) continue
      try {
        const id = await transport?.send(chat, action.text)
        if (id) remember(ours, id)
      } catch (err) {
        log('warn', 'reply not sent', { chat, error: err?.message })
      }
    }
  }

  function enqueue(chat, job) {
    const next = (queues.get(chat) ?? Promise.resolve()).then(job, job)
    queues.set(chat, next)
    next.finally(() => queues.get(chat) === next && queues.delete(chat))
    return next
  }

  // Voice notes longer than this are not downloaded: the API answers "please send a shorter one".
  // Same as WA_VOICE_MAX_SECONDS in @pulse/shared.
  const MAX_VOICE_SECONDS = 120

  async function runTurn(chat, batch) {
    const parts = []
    for (const p of batch.parts) {
      if (p.kind === 'voice' && p.loadAudio && (p.seconds ?? 0) <= MAX_VOICE_SECONDS) {
        try {
          const audio = await p.loadAudio()
          parts.push({ id: p.id, kind: 'voice', seconds: p.seconds ?? null, mime: audio.mime, audio: audio.data.toString('base64') })
        } catch (err) {
          log('warn', 'voice note not downloaded', { chat, error: err?.message })
          parts.push({ id: p.id, kind: 'voice', seconds: p.seconds ?? null })
        }
      } else if (p.kind === 'voice') {
        parts.push({ id: p.id, kind: 'voice', seconds: p.seconds ?? null })
      } else {
        parts.push({ id: p.id, kind: p.kind, ...(p.text ? { text: p.text } : {}) })
      }
    }
    const event = {
      id: turnId(parts.map((p) => p.id)),
      type: 'message',
      channelNumber,
      from: batch.from,
      name: batch.name ?? null,
      at: new Date(batch.last).toISOString(),
      parts,
    }
    await act(chat, await post(event))
  }

  function flush(chat) {
    const batch = batches.get(chat)
    if (!batch) return Promise.resolve()
    clearTimeout(batch.timer)
    batches.delete(chat)
    return enqueue(chat, () => runTurn(chat, batch))
  }

  return {
    /** Where replies go: the Baileys socket, or the simulator. */
    setTransport(next) {
      transport = next
    },

    /** The linked number, once known (the API finds the business from it). */
    setChannelNumber(number) {
      channelNumber = digitsOf(number)
    },

    /**
     * A message from the transport:
     *   { id, chat, from, name, fromMe, isGroup, isBroadcast, kind: 'text'|'voice'|'other', text, seconds, loadAudio }
     * Returns why it was ignored, or 'queued' / 'staff'.
     */
    receive(msg) {
      if (!msg?.id || !msg.chat) return 'ignored:invalid'
      if (msg.isGroup || msg.isBroadcast) return 'ignored:not-a-chat'
      if (seen.has(msg.id)) return 'ignored:duplicate'
      remember(seen, msg.id)
      if (msg.fromMe) {
        if (ours.has(msg.id)) return 'ignored:ours'
        if (!channelNumber) return 'ignored:not-linked'
        // Staff wrote from the business phone: the API pauses the agent in this chat.
        const event = { id: turnId([msg.id]), type: 'staff_message', channelNumber, to: digitsOf(msg.from), at: new Date(now()).toISOString() }
        enqueue(msg.chat, () => post(event))
        return 'staff'
      }
      const from = digitsOf(msg.from)
      if (allowed.size && !allowed.has(from)) return 'ignored:not-allowed'
      if (!channelNumber) return 'ignored:not-linked'

      const t = now()
      const batch = batches.get(msg.chat) ?? { from, name: msg.name, parts: [], started: t }
      batch.parts.push({ id: msg.id, kind: msg.kind ?? 'other', text: msg.text, seconds: msg.seconds, loadAudio: msg.loadAudio })
      batch.last = t
      if (msg.name) batch.name = msg.name
      clearTimeout(batch.timer)
      batches.set(msg.chat, batch)
      const wait = Math.max(0, Math.min(batchMs, batch.started + maxBatchMs - t))
      if (wait === 0) flush(msg.chat)
      else batch.timer = setTimeout(() => flush(msg.chat), wait)
      return 'queued'
    },

    /** The link went up or down: tell the API so the dashboard shows it. */
    connection(status) {
      if (!channelNumber) return Promise.resolve()
      const event = { id: turnId([`connection:${status}:${now()}`]), type: 'connection', channelNumber, status, at: new Date(now()).toISOString() }
      return post(event)
    },

    /** A QR code to link the number: the API shows it to the business owner in the dashboard. */
    qr(code) {
      if (!channelNumber) return Promise.resolve()
      return post({ id: turnId([`qr:${code}`]), type: 'qr', channelNumber, qr: code, at: new Date(now()).toISOString() })
    },

    /** Send every waiting batch now and wait for all turns (tests, and a clean shutdown). */
    async drain() {
      await Promise.all([...batches.keys()].map(flush))
      await Promise.all([...queues.values()])
    },
  }
}
