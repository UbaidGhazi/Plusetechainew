// Click-to-chat link and QR code for the client's WhatsApp Business number (plan Section 10).
// Runs locally, so the number never goes to a third-party QR website.
//
//   npm run whatsapp:link -- --number "+1 555 010 0200" [--text "Hi! I'd like to ask about a property."]
//                           [--voice "+1 555 010 0100"]... [--out .data/whatsapp]
//
// --voice: the client's voice receptionist number(s); the script refuses to make a link for them.
// Writes whatsapp-link.txt, whatsapp-qr.svg and whatsapp-qr.png to --out (default .data/whatsapp,
// which Git ignores: the number is client data). Scan the PNG from a test phone to check it.
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import QRCode from 'qrcode'
import { clickToChatLink } from '@pulse/shared'

// The seeded shared voice number is always refused too.
const SEEDED_VOICE_NUMBERS = ['+1 555 010 0100']

export async function writeWhatsappKit({ number, text = '', voiceNumbers = [], out }) {
  const link = clickToChatLink(number, { text, voiceNumbers: [...SEEDED_VOICE_NUMBERS, ...voiceNumbers] })
  await mkdir(out, { recursive: true })
  // Error correction "M" and a 4-module quiet zone scan reliably on printed cards and screens.
  const options = { errorCorrectionLevel: 'M', margin: 4 }
  const files = {
    link: path.join(out, 'whatsapp-link.txt'),
    svg: path.join(out, 'whatsapp-qr.svg'),
    png: path.join(out, 'whatsapp-qr.png'),
  }
  await writeFile(files.link, `${link}\n`)
  await writeFile(files.svg, await QRCode.toString(link, { ...options, type: 'svg' }))
  await QRCode.toFile(files.png, link, { ...options, width: 1024 })
  return { link, files }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const { values } = parseArgs({
    options: {
      number: { type: 'string' },
      text: { type: 'string', default: '' },
      voice: { type: 'string', multiple: true, default: [] },
      out: { type: 'string', default: '.data/whatsapp' },
    },
  })
  if (!values.number) {
    console.error('Give the client’s WhatsApp Business number: --number "+1 555 010 0200"')
    process.exit(1)
  }
  try {
    const { link, files } = await writeWhatsappKit({ number: values.number, text: values.text, voiceNumbers: values.voice, out: values.out })
    console.log(`Link: ${link}`)
    console.log(`Saved: ${Object.values(files).join(', ')}`)
  } catch (err) {
    console.error(err.message)
    process.exit(1)
  }
}
