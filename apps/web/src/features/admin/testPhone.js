import { decodeToFloats, encodeFloats, fromBase64, toBase64 } from './mulaw.js'

// The admin's browser test phone: the microphone and speaker act as the caller, and the browser talks
// to the voice bridge in Twilio's Media Stream format, so the call runs exactly like a phone call
// (same agent, same actions; it is marked as a test, so it cannot transfer and leaves no missed call).
//
// startTestCall({ token, path, rate, onState, onLevel }) -> { hangUp() }
// rate: samples a second, as the server set this call up (twice a phone call's, so it sounds clearer).
// onState: 'connecting' | 'live' | 'ended' | 'failed'

const FRAME = 1024 // 64 ms of audio a message at 16 kHz
const LEAD_S = 0.4 // sound kept waiting before it plays, so a slow moment on the internet is not heard as a break
const LEAD_STEP_S = 0.15 // added each time the sound ran out all the same
const MAX_LEAD_S = 1
const ECHO = 0.06 // while the agent speaks, quieter sound is its own voice coming back or background noise
const SAME_SPEECH_S = 0.6 // a longer wait than this is a pause between answers, not a break

/** When each piece of the agent's voice should start, in seconds. A new answer waits a little; its pieces then follow without a gap. */
export function createSchedule() {
  let lead = LEAD_S
  let playAt = -Infinity // nothing has played yet
  return {
    add(now, duration) {
      if (playAt < now) {
        if (now - playAt < SAME_SPEECH_S) lead = Math.min(MAX_LEAD_S, lead + LEAD_STEP_S)
        playAt = now + lead
      }
      const start = playAt
      playAt += duration
      return start
    },
    clear() {
      playAt = -Infinity
    },
    /** Seconds until everything has played. */
    left: (now) => Math.max(0, playAt - now),
  }
}

export async function startTestCall({ token, path, rate = 8000, onState = () => {}, onLevel = () => {} }) {
  onState('connecting')
  const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })
  const ctx = new AudioContext({ sampleRate: rate }) // the browser resamples the microphone
  ctx.resume().catch(() => {}) // some browsers start it paused
  const source = ctx.createMediaStreamSource(mic)
  const processor = ctx.createScriptProcessor(FRAME, 1, 1)
  const mute = ctx.createGain()
  mute.gain.value = 0
  source.connect(processor)
  processor.connect(mute)
  mute.connect(ctx.destination)

  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${path}`)
  const schedule = createSchedule()
  let playing = []
  let ended = false
  let live = false

  const stop = (state) => {
    if (ended) return
    ended = true
    processor.disconnect()
    source.disconnect()
    mic.getTracks().forEach((t) => t.stop())
    ctx.close().catch(() => {})
    if (ws.readyState <= 1) ws.close()
    onState(state)
  }

  processor.onaudioprocess = (e) => {
    if (ws.readyState !== 1) return
    const floats = e.inputBuffer.getChannelData(0)
    let peak = 0
    for (let i = 0; i < floats.length; i++) peak = Math.max(peak, Math.abs(floats[i]))
    onLevel(peak)
    if (peak < ECHO && schedule.left(ctx.currentTime) > 0) floats.fill(0)
    ws.send(JSON.stringify({ event: 'media', media: { payload: toBase64(encodeFloats(floats)) } }))
  }

  ws.onopen = () => {
    ws.send(JSON.stringify({ event: 'start', start: { streamSid: 'browser-test', callSid: null, customParameters: { token } } }))
  }
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data)
    if (msg.event === 'media') {
      // "Live" once the agent speaks: shown earlier, the caller talks into the silence before it.
      if (!live) onState('live')
      live = true
      const floats = decodeToFloats(fromBase64(msg.media.payload))
      const buffer = ctx.createBuffer(1, floats.length, rate)
      buffer.copyToChannel(floats, 0)
      const node = ctx.createBufferSource()
      node.buffer = buffer
      node.connect(ctx.destination)
      node.start(schedule.add(ctx.currentTime, buffer.duration))
      playing.push(node)
      node.onended = () => (playing = playing.filter((n) => n !== node))
    } else if (msg.event === 'clear') {
      // The caller talked over the agent: stop its voice at once.
      playing.forEach((n) => n.stop())
      playing = []
      schedule.clear()
    } else if (msg.event === 'mark') {
      // Like Twilio: send the mark back once everything before it has played.
      const wait = schedule.left(ctx.currentTime) * 1000
      setTimeout(() => ws.readyState === 1 && ws.send(JSON.stringify({ event: 'mark', mark: msg.mark })), wait)
    }
  }
  ws.onclose = () => stop('ended')
  ws.onerror = () => stop('failed')

  return {
    hangUp() {
      if (ws.readyState === 1) ws.send(JSON.stringify({ event: 'stop' }))
      stop('ended')
    },
  }
}
