import { randomUUID } from 'node:crypto'
import { createGateway } from './gateway.js'

// A pretend WhatsApp (plan Section 12): test phones that send text, voice notes and other media to a
// linked business number, through the real gateway, with no Baileys and no phone. Replies the API
// asks for are collected per customer, so tests can read what each phone received.
//
//   const sim = createWhatsAppSimulator({ secret, deliver, businessNumber: '15550100300' })
//   await sim.phone('15550109001', 'Dana').says('Do you clean ovens?')
//   await sim.settle()
//   sim.inbox('15550109001') -> ['Yes, oven cleaning is part of a deep clean ...']

export function createWhatsAppSimulator({ secret, deliver, businessNumber, allow = [], batchMs = 0, now = () => Date.now() }) {
  let n = 0
  const run = randomUUID().slice(0, 8) // message ids are unique across simulators, as on WhatsApp
  const inboxes = new Map()
  const results = []

  const transport = {
    async send(chat, text) {
      const to = chat.split('@')[0]
      if (!inboxes.has(to)) inboxes.set(to, [])
      inboxes.get(to).push(text)
      return `sim-out-${run}-${++n}`
    },
  }
  const gateway = createGateway({ secret, deliver, transport, allow, batchMs, now })
  gateway.setChannelNumber(businessNumber)

  const receive = (msg) => {
    const result = gateway.receive(msg)
    results.push(result)
    return result
  }

  return {
    gateway,
    results,
    phone(number, name = null) {
      const chat = `${number}@s.whatsapp.net`
      const base = () => ({ id: `sim-in-${run}-${++n}`, chat, from: chat, name })
      return {
        says: (text) => receive({ ...base(), kind: 'text', text }),
        sendsVoice: (audio, { mime = 'audio/ogg; codecs=opus', seconds = 5 } = {}) =>
          receive({ ...base(), kind: 'voice', seconds, loadAudio: async () => ({ mime, data: Buffer.from(audio) }) }),
        sendsPhoto: () => receive({ ...base(), kind: 'other' }),
        /** The same message delivered twice (WhatsApp can repeat). */
        repeats: (id, text) => receive({ id, chat, from: chat, name, kind: 'text', text }),
      }
    },
    /** Staff typing on the business phone itself. */
    staffWrites(toNumber) {
      return receive({ id: `sim-staff-${run}-${++n}`, chat: `${toNumber}@s.whatsapp.net`, from: `${toNumber}@s.whatsapp.net`, fromMe: true, kind: 'text', text: '…' })
    },
    groupMessage(text) {
      return receive({ id: `sim-in-${run}-${++n}`, chat: '120363000000000000@g.us', from: '15550109009@s.whatsapp.net', isGroup: true, kind: 'text', text })
    },
    inbox: (number) => inboxes.get(number) ?? [],
    settle: () => gateway.drain(),
  }
}
