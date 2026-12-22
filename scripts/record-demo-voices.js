// Records the free voice demo's answers once: every line in packages/shared/siteCopy/demoAgent.js
// in each of the four voices, saved as MP3 in apps/web/public/demo-voice/<voice>/<line>.mp3.
// Visitors then hear these files, so the demo costs nothing per visitor. Run again after an answer
// or a price changes: scripts/demo-voice-lines.json holds what each clip says, so only new and
// changed lines are recorded (--dry shows how many, --force records all):
//   node --env-file=.env scripts/record-demo-voices.js [--dry] [--force]
// Clips for lines that no longer exist are removed. Needs DEEPGRAM_API_KEY (never printed).
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { VOICES } from '../packages/shared/siteCopy/freeDemos.js'
import { LINES, voiceText } from '../packages/shared/siteCopy/demoAgent.js'

const MODELS = { helena: 'aura-2-helena-en', andromeda: 'aura-2-andromeda-en', thalia: 'aura-2-thalia-en', athena: 'aura-2-athena-en' }
const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'web', 'public', 'demo-voice')
const key = process.env.DEEPGRAM_API_KEY
const force = process.argv.includes('--force')
const dry = process.argv.includes('--dry')
const ids = Object.keys(LINES)
const linesFile = join(dirname(fileURLToPath(import.meta.url)), 'demo-voice-lines.json')
const said = existsSync(linesFile) ? JSON.parse(readFileSync(linesFile, 'utf8')) : {}
const now = Object.fromEntries(ids.map((id) => [id, voiceText(id, '{name}')]))
const started = Date.now()

if (!key) {
  console.error('DEEPGRAM_API_KEY is not set. Run: node --env-file=.env scripts/record-demo-voices.js')
  process.exit(1)
}

let made = 0
let removed = 0
let chars = 0
const dirOf = (voice) => join(root, voice.key)
for (const voice of VOICES) {
  mkdirSync(dirOf(voice), { recursive: true })
  for (const file of readdirSync(dirOf(voice))) {
    if (file.endsWith('.mp3') && !ids.includes(file.slice(0, -4))) {
      if (!dry) rmSync(join(dirOf(voice), file))
      removed++
    }
  }
}

async function record(voice, id) {
  const text = voiceText(id, voice.name)
  made++
  chars += text.length
  if (dry) return
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`https://api.deepgram.com/v1/speak?model=${MODELS[voice.key]}&encoding=mp3`, {
        method: 'POST',
        headers: { Authorization: `Token ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
        signal: AbortSignal.timeout(30_000),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      writeFileSync(join(dirOf(voice), `${id}.mp3`), Buffer.from(await res.arrayBuffer()))
      return
    } catch (err) {
      if (attempt === 3) throw new Error(`${voice.key}/${id}: ${err.message}`, { cause: err })
      await new Promise((done) => setTimeout(done, attempt * 1000))
    }
  }
}

// A line counts as recorded once all four voices have it, so a run that stops half way carries on
// from there next time.
const saveLines = () => writeFileSync(linesFile, `${JSON.stringify(Object.fromEntries(ids.filter((id) => id in said).map((id) => [id, said[id]])), null, 2)}\n`)
for (const id of ids) {
  const same = said[id] === now[id] && !force
  try {
    await Promise.all(VOICES.filter((v) => !same || !existsSync(join(dirOf(v), `${id}.mp3`))).map((v) => record(v, id)))
  } catch (err) {
    console.error(`Stopped at ${err.message}. Run it again to carry on from there.`)
    process.exit(1)
  }
  said[id] = now[id]
  if (!same && !dry) saveLines()
}
if (!dry) saveLines()
console.log(`${dry ? 'Would record' : 'Recorded'} ${made} clips (${chars} characters), ${dry ? 'remove' : 'removed'} ${removed} old clips, in apps/web/public/demo-voice (${Math.round((Date.now() - started) / 1000)}s).`)
