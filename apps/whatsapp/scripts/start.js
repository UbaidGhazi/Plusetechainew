import { join } from 'node:path'
import QRCode from 'qrcode'
import { loadConfig } from '../src/config.js'
import { createGateway } from '../src/gateway.js'
import { startBaileys } from '../src/baileys.js'

// npm run whatsapp: link a WhatsApp number (scan the QR code with WhatsApp > Linked devices) and
// pass its messages to the API's WhatsApp agent. Ctrl+C stops all replies.

let config
try {
  config = loadConfig()
} catch (err) {
  console.error(`WhatsApp gateway not started:\n${err.message}`)
  process.exit(1)
}

const log = (level, message, data = {}) => {
  if (level === 'debug' && !process.env.WA_DEBUG) return
  console.log(`[whatsapp] ${level} ${message}${Object.keys(data).length ? ' ' + JSON.stringify(data) : ''}`)
}

// The number the admin added for the business: QR codes go to its dashboard, and only it may link.
const gateway = createGateway({
  secret: config.secret,
  allow: config.allow,
  batchMs: config.batchMs,
  log,
  deliver: async (body, headers) => {
    const res = await fetch(new URL('/api/whatsapp/events', config.apiUrl), { method: 'POST', headers, body })
    return { status: res.status, json: await res.json().catch(() => null) }
  },
})

gateway.setChannelNumber(config.number)
log('info', config.allow.length ? `answering only ${config.allow.length} allowlisted number(s)` : 'answering everyone (allowlist off)')
const link = await startBaileys({
  gateway,
  authDir: join(config.dataDir, 'auth'),
  expectNumber: config.number,
  log,
  onQr: async (qr) => {
    console.log('\nScan this in the dashboard (WhatsApp screen), or here, with WhatsApp > Linked devices > Link a device:\n')
    console.log(await QRCode.toString(qr, { type: 'terminal', small: true }))
  },
})

const stop = async () => {
  log('info', 'stopping')
  await link.stop()
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
