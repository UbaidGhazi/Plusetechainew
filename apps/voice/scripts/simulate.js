// Plays one simulated call against a running API (npm run dev) and prints what the caller hears.
//   npm run simulate -w apps/voice -- [digit] [question]
// Needs VOICE_WEBHOOK_SECRET in .env, the same value the API uses. Uses the seeded shared number.
// Note: it really creates a phone lead and uses minutes in the local database.
import { createVoiceSimulator } from '../index.js'

const secret = process.env.VOICE_WEBHOOK_SECRET
if (!secret) {
  console.error('Set VOICE_WEBHOOK_SECRET in .env (the API needs the same value).')
  process.exit(1)
}
const api = (process.env.VOICE_API_URL || 'http://127.0.0.1:3001').replace(/\/$/, '')
const [digit = '1', question = 'What are your hours?'] = process.argv.slice(2)

const sim = createVoiceSimulator({
  secret,
  deliver: async (body, headers) => {
    const res = await fetch(`${api}/api/voice/events`, { method: 'POST', body, headers })
    return { status: res.status, json: await res.json().catch(() => null) }
  },
  onDeliveryFailed: (f) => console.error(`delivery failed: ${f.type} (${f.status})`),
})

const call = await sim.call('+1 555 010 0100')
const steps = [
  () => call.press(digit),
  () => call.say(question),
  () => call.say('callback please'),
  () => call.say('Sam Example'),
  () => call.say('555 010 9999'),
  () => call.say('Wants to book a visit next week.'),
]
for (const step of steps) {
  if (call.ended) break
  await step()
}
if (!call.ended) await call.hangUp()
else await call.event('call.ended')
await call.reportUsage()
for (const line of call.heard) console.log(`caller hears: ${line}`)
if (call.voicemail) console.log(`sent to voicemail: ${call.voicemail}`)
