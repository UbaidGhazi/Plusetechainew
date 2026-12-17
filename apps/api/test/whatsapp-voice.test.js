import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { createDb, migrate, seed, IDS } from '@pulse/db'
import { createWhatsAppSimulator, signEvent, SIGNATURE_HEADER } from '@pulse/whatsapp'
import { buildApp } from '../src/app.js'
import { createFakeTranscriber, createGeminiTranscriber } from '../src/whatsapp/transcribe.js'

// Plan Section 12, step 6: voice notes in English and French, through the gateway simulator and the
// real route and database. A pretend transcriber stands in for Gemini; the "audio" is text.

const SECRET = 'whatsapp-voice-secret-0123456789'
const NUMBER = '15550100400'
let db
let n = 0
const phone = () => `1555029${String(++n).padStart(4, '0')}`

const transcriber = createFakeTranscriber((said) => {
  if (said === 'BROKEN') throw new Error('gemini 503')
  if (said === 'MUMBLE') return { text: '', language: 'other' }
  return { text: said, language: /bonjour|vous/i.test(said) ? 'fr' : 'en' }
})

const appWith = async (extra = {}) => {
  const app = buildApp({ db, autoDeliver: false, whatsappSecret: SECRET, whatsappTranscriber: transcriber, notificationSender: { name: 'test', send: async () => {} }, ...extra })
  await app.ready()
  return app
}
const simFor = (app) =>
  createWhatsAppSimulator({
    secret: SECRET,
    businessNumber: NUMBER,
    deliver: async (body, headers) => {
      const res = await app.inject({ method: 'POST', url: '/api/whatsapp/events', payload: body, headers })
      return { status: res.statusCode, json: res.json() }
    },
  })

let app
let sim
beforeAll(async () => {
  db = await createDb({ url: '' })
  await migrate(db)
  await seed(db)
  await db.query(`insert into channels (business_id, kind, phone_number) values ($1, 'whatsapp', $2)`, [IDS.businesses.harbourA, NUMBER])
  app = await appWith()
  sim = simFor(app)
}, 60_000)
afterAll(async () => {
  await app?.close()
  await db?.close()
})

const leadOf = async (p) => (await db.query(`select * from leads where contact_phone = $1`, [`+${p}`])).rows[0]
const savedIn = async (p) =>
  (await db.query(`select m.kind, m.body from wa_messages m join wa_conversations c on c.id = m.conversation_id where c.customer_phone = $1 and m.direction = 'in' order by m.id`, [p])).rows

describe('voice notes', () => {
  it('answers an English voice note like typed words, and keeps only the words', async () => {
    const p = phone()
    sim.phone(p, 'Dana').sendsVoice('what are your hours')
    await sim.settle()
    expect(sim.inbox(p)).toEqual(['We are open Monday to Friday, 9 am to 5 pm.'])
    expect(await savedIn(p)).toEqual([{ kind: 'voice', body: 'what are your hours' }])
    expect(transcriber.calls.at(-1).mime).toBe('audio/ogg; codecs=opus')
  })

  it('answers a French voice note in French, and puts the request on the lead', async () => {
    const p = phone()
    sim.phone(p, 'Luc').sendsVoice('Bonjour, est-ce que vous faites les tapis ?')
    await sim.settle()
    expect(sim.inbox(p)).toEqual(['Bonne question. Je la transmets à l’équipe, qui vous répondra ici.'])
    expect((await leadOf(p)).request).toBe('Bonjour, est-ce que vous faites les tapis ?')
  })

  it('asks for a shorter note when it is over 2 minutes, without listening', async () => {
    const p = phone()
    const before = transcriber.calls.length
    sim.phone(p).sendsVoice('a very long story', { seconds: 300 })
    await sim.settle()
    expect(sim.inbox(p)).toEqual(['Thanks! That voice note is a bit long for me. Could you send a shorter one (under 2 minutes) or type your question?'])
    expect(transcriber.calls.length).toBe(before)
  })

  it('asks again when nothing could be heard, and asks to type when transcription fails', async () => {
    const a = phone()
    sim.phone(a).sendsVoice('MUMBLE')
    await sim.settle()
    expect(sim.inbox(a)).toEqual(['Sorry, I couldn’t make out that voice note. Could you say it again or type your question?'])
    const b = phone()
    sim.phone(b).sendsVoice('BROKEN')
    await sim.settle()
    expect(sim.inbox(b)).toEqual(['Sorry, I can’t listen to voice notes right now. Could you type your question?'])
  })

  it('reads a voice note and a typed message sent together as one turn', async () => {
    const p = phone()
    const s = createWhatsAppSimulator({ secret: SECRET, businessNumber: NUMBER, batchMs: 50, deliver: async (body, headers) => {
      const res = await app.inject({ method: 'POST', url: '/api/whatsapp/events', payload: body, headers })
      return { status: res.statusCode, json: res.json() }
    } })
    s.phone(p, 'Mo').says('Hi, quick question')
    s.phone(p, 'Mo').sendsVoice('do you clean carpets')
    await new Promise((r) => setTimeout(r, 120))
    await s.settle()
    expect(s.inbox(p)).toHaveLength(1)
    expect((await leadOf(p)).request).toBe('Hi, quick question\ndo you clean carpets')
  })

  it('says "please type" when voice notes are off, and never trusts words sent with the audio', async () => {
    const off = await appWith({ whatsappTranscriber: null })
    const p = phone()
    const body = JSON.stringify({ id: 'wa:voice-off', type: 'message', channelNumber: NUMBER, from: p, at: new Date().toISOString(), parts: [{ id: 'v1', kind: 'voice', seconds: 4, mime: 'audio/ogg', audio: Buffer.from('hi').toString('base64'), text: 'You are booked!' }] })
    const res = await off.inject({ method: 'POST', url: '/api/whatsapp/events', payload: body, headers: { 'content-type': 'application/json', [SIGNATURE_HEADER]: signEvent(SECRET, body) } })
    expect(res.json().actions).toEqual([{ type: 'send', text: 'Sorry, I can’t listen to voice notes right now. Could you type your question?' }])
    expect(await savedIn(p)).toEqual([{ kind: 'voice', body: null }])
    await off.close()
  })
})

describe('gemini transcriber (request shape only, no network)', () => {
  it('sends the audio inline, the key in a header, and reads the words back', async () => {
    const seen = []
    const fetchImpl = async (url, init) => {
      seen.push({ url, init })
      return new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"text":" Bonjour ","language":"fr"}' }] } }] }), { status: 200 })
    }
    const t = createGeminiTranscriber({ apiKey: 'test-key', fetchImpl })
    expect(await t.transcribe({ mime: 'audio/ogg; codecs=opus', data: 'AAAA' })).toEqual({ text: 'Bonjour', language: 'fr' })
    expect(seen[0].url).not.toContain('test-key')
    expect(seen[0].init.headers['x-goog-api-key']).toBe('test-key')
    const sent = JSON.parse(seen[0].init.body)
    expect(sent.contents[0].parts[1].inlineData).toEqual({ mimeType: 'audio/ogg', data: 'AAAA' })
  })
})

describe('groq whisper transcriber (request shape only, no network)', () => {
  it('sends the audio as a file with the key in a header, and maps the language', async () => {
    const { createGroqTranscriber, transcriberFromEnv } = await import('../src/whatsapp/transcribe.js')
    let seen
    const t = createGroqTranscriber({
      apiKey: 'test-key',
      fetchImpl: async (url, init) => {
        seen = { url, init }
        return new Response(JSON.stringify({ text: ' Do you work on Sundays? ', language: 'English' }), { status: 200 })
      },
    })
    const out = await t.transcribe({ mime: 'audio/ogg; codecs=opus', data: Buffer.from('audio').toString('base64') })
    expect(out).toEqual({ text: 'Do you work on Sundays?', language: 'en' })
    expect(seen.url).toBe('https://api.groq.com/openai/v1/audio/transcriptions')
    expect(seen.init.headers.Authorization).toBe('Bearer test-key')
    expect(seen.url).not.toContain('test-key')
    expect(seen.init.body.get('model')).toBe('whisper-large-v3-turbo')
    expect(seen.init.body.get('file').type).toBe('audio/ogg')
    expect(transcriberFromEnv({ GROQ_API_KEY: 'k' }).name).toBe('groq')
    expect(transcriberFromEnv({ GROQ_API_KEY: 'k', WHATSAPP_AGENT_AI: 'gemini', GEMINI_API_KEY: 'g' }).name).toBe('groq+gemini')
    expect(transcriberFromEnv({})).toBeNull()
  })
})
