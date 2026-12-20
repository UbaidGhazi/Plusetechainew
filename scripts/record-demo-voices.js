// Records the free voice demo's answers once: every line in packages/shared/siteCopy/demoAgent.js
// in each of the four voices, saved as MP3 in apps/web/public/demo-voice/<voice>/<line>.mp3.
// Visitors then hear these files, so the demo costs nothing per visitor. Run again only after an
// answer changes (delete that line's clips first, or use --force for all):
//   node --env-file=.env scripts/record-demo-voices.js [--force]
// Clips for lines that no longer exist are removed. Needs DEEPGRAM_API_KEY (never printed).
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VOICES } from '../packages/shared/siteCopy/freeDemos.js'
import { LINES, voiceText } from '../packages/shared/siteCopy/demoAgent.js'

const MODELS = { helena: 'aura-2-helena-en', andromeda: 'aura-2-andromeda-en', thalia: 'aura-2-thalia-en', athena: 'aura-2-athena-en' }
const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'web', 'public', 'demo-voice')
const key = process.env.DEEPGRAM_API_KEY
const force = process.argv.includes('--force')
const ids = Object.keys(LINES)

if (!key) {
  console.error('DEEPGRAM_API_KEY is not set. Run: node --env-file=.env scripts/record-demo-voices.js')
  process.exit(1)
}

let made = 0
let removed = 0
let chars = 0
for (const voice of VOICES) {
  const dir = join(root, voice.key)
  mkdirSync(dir, { recursive: true })
  for (const file of readdirSync(dir)) {
    if (file.endsWith('.mp3') && !ids.includes(file.slice(0, -4))) {
      rmSync(join(dir, file))
      removed++
    }
  }
  for (const id of ids) {
    const file = join(dir, `${id}.mp3`)
    if (existsSync(file) && !force) continue
    const text = voiceText(id, voice.name)
    const res = await fetch(`https://api.deepgram.com/v1/speak?model=${MODELS[voice.key]}&encoding=mp3`, {
      method: 'POST',
      headers: { Authorization: `Token ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    })
    if (!res.ok) {
      console.error(`Deepgram refused ${voice.key}/${id}: HTTP ${res.status}`)
      process.exit(1)
    }
    writeFileSync(file, Buffer.from(await res.arrayBuffer()))
    made++
    chars += text.length
  }
}
console.log(`Recorded ${made} clips (${chars} characters), removed ${removed} old clips, in apps/web/public/demo-voice.`)
