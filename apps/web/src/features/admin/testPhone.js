import { decodeToFloats, encodeFloats, fromBase64, toBase64 } from './mulaw.js'

// The admin's browser test phone: the microphone and speaker act as the caller, and the browser talks
// to the voice bridge in Twilio's Media Stream format, so the call runs exactly like a phone call
// (same agent, same actions; it is marked as a test, so it cannot transfer and leaves no missed call).
//
// startTestCall({ token, path, onState, onLevel }) -> { hangUp() }
// onState: 'connecting' | 'live' | 'ended' | 'failed'

const RATE = 8000
const FRAME = 512 // 64 ms of audio a message

export async function startTestCall({ token, path, onState = () => {}, onLevel = () => {} }) {
  onState('connecting')
  const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } })
  const ctx = new AudioContext({ sampleRate: RATE }) // the browser resamples the microphone to 8 kHz
  const source = ctx.createMediaStreamSource(mic)
  const processor = ctx.createScriptProcessor(FRAME, 1, 1)
  const mute = ctx.createGain()
  mute.gain.value = 0
  source.connect(processor)
  processor.connect(mute)
  mute.connect(ctx.destination)

  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${path}`)
  let playAt = 0
  let playing = []
  let ended = false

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
    ws.send(JSON.stringify({ event: 'media', media: { payload: toBase64(encodeFloats(floats)) } }))
  }

  ws.onopen = () => {
    ws.send(JSON.stringify({ event: 'start', start: { streamSid: 'browser-test', callSid: null, customParameters: { token } } }))
    onState('live')
  }
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data)
    if (msg.event === 'media') {
      const floats = decodeToFloats(fromBase64(msg.media.payload))
      const buffer = ctx.createBuffer(1, floats.length, RATE)
      buffer.copyToChannel(floats, 0)
      const node = ctx.createBufferSource()
      node.buffer = buffer
      node.connect(ctx.destination)
      playAt = Math.max(playAt, ctx.currentTime + 0.05)
      node.start(playAt)
      playAt += buffer.duration
      playing.push(node)
      node.onended = () => (playing = playing.filter((n) => n !== node))
    } else if (msg.event === 'clear') {
      // The caller talked over the agent: stop its voice at once.
      playing.forEach((n) => n.stop())
      playing = []
      playAt = 0
    } else if (msg.event === 'mark') {
      // Like Twilio: send the mark back once everything before it has played.
      const wait = Math.max(0, playAt - ctx.currentTime) * 1000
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
