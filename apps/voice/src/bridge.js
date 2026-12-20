import { WebSocket, WebSocketServer } from 'ws'

// Live voice bridge (docs/ai-receptionist-plan.md, step 2).
//
// One phone call = one Twilio Media Stream socket + one Deepgram Voice Agent socket:
//
//   Twilio  {event:'media', media:{payload:<base64 μ-law 8 kHz>}}  ──►  Deepgram (raw binary frames)
//   Twilio  ◄── {event:'media', …} ◄──  Deepgram binary audio (μ-law 8 kHz)
//   Deepgram UserStartedSpeaking  ──►  Twilio {event:'clear'}   (the caller talks over the agent)
//   Deepgram FunctionCallRequest  ──►  hooks.functionCall  ──►  FunctionCallResponse
//
// The bridge knows nothing about businesses or leads: the hooks (the API) decide everything.
// No audio is stored; the transcript is kept in memory for hooks.ended and then dropped.
//
// hooks:
//   start({ callSid, streamSid, parameters })  -> { settings, context } or null to refuse the stream
//   functionCall({ name, args, context })      -> { content, after?: 'hangup' | 'transfer' }
//   hangup(context)                            -> ends the phone call (after the goodbye has played)
//   transfer(context)                          -> hands the call to a person (after "connecting you" has played)
//   failed(context, reason)                    -> what the caller hears when the agent cannot go on
//   ended({ context, transcript, reason })     -> after the call, once
//
// A call lasts at most maxCallMs: a minute before, the agent says time is nearly up; at the limit it
// says goodbye and the call ends. Keypad 0 tells the agent the caller wants a person.

export const DEEPGRAM_AGENT_URL = 'wss://agent.deepgram.com/v1/agent/converse'
const MAX_QUEUED_FRAMES = 100 // about 2 seconds of caller audio while Deepgram is being set up
const AFTER_MARK = 'deskavo-after'
export const DEFAULT_MAX_CALL_MS = 10 * 60_000
const WARN_BEFORE_MS = 60_000
const TIME_NEARLY_UP = 'Just so you know, we are nearly out of time on this call. Is there anything else I can quickly help you with?'
const TIME_UP = 'We have reached the time limit for this call. Thank you for calling Deskavo, and goodbye.'
const PRESSED_ZERO = '(The caller pressed 0 on the keypad: they want to talk to a person.)'

/** The socket to Deepgram's Voice Agent API. */
export function openDeepgramAgent(apiKey, url = DEEPGRAM_AGENT_URL) {
  return new WebSocket(url, { headers: { Authorization: `Token ${apiKey}` } })
}

const send = (socket, message) => {
  if (socket?.readyState === 1) socket.send(typeof message === 'string' || Buffer.isBuffer(message) ? message : JSON.stringify(message))
}

/** Runs one call between a Twilio Media Stream socket and the agent. */
export function runCall({ twilio, openAgent, hooks, keepAliveMs = 8_000, hangupTimeoutMs = 10_000, maxCallMs = DEFAULT_MAX_CALL_MS, log = () => {} }) {
  let agent = null
  let streamSid = null
  let context = null
  let settings = null // holds the AI key: kept apart from context, which the hooks see
  let ready = false
  let done = false
  let after = null // 'hangup' | 'transfer', run once the agent's last words have played
  let keepAlive = null
  let hangupTimer = null
  let endReason = null // set when the bridge itself ends the call (time limit)
  const limitTimers = []
  const queued = []
  const transcript = []
  const cancelled = new Set()

  function finish(reason) {
    if (done) return
    done = true
    clearInterval(keepAlive)
    clearTimeout(hangupTimer)
    limitTimers.forEach(clearTimeout)
    try {
      agent?.close()
    } catch {
      /* already closed */
    }
    if (context) Promise.resolve(hooks.ended?.({ context, transcript: [...transcript], reason })).catch((err) => log('voice: after-call work failed', err?.code ?? err?.message))
  }

  async function fail(reason) {
    if (done) return
    log(`voice: agent stopped (${reason})`)
    if (context) await Promise.resolve(hooks.failed?.(context, reason)).catch(() => {})
    finish(reason)
  }

  async function runAfter() {
    if (done || !after) return
    clearTimeout(hangupTimer)
    const kind = after
    after = null
    await Promise.resolve(hooks[kind]?.(context)).catch(() => {})
    finish(kind === 'transfer' ? 'transferred' : (endReason ?? 'agent_hung_up'))
  }

  function startTimeLimit() {
    limitTimers.push(setTimeout(() => send(agent, { type: 'InjectAgentMessage', message: TIME_NEARLY_UP }), Math.max(0, maxCallMs - WARN_BEFORE_MS)))
    limitTimers.push(
      setTimeout(() => {
        if (done || after) return
        endReason = 'time_limit'
        after = 'hangup'
        send(agent, { type: 'InjectAgentMessage', message: TIME_UP })
        hangupTimer = setTimeout(runAfter, hangupTimeoutMs) // if the goodbye never finishes playing
      }, maxCallMs),
    )
  }

  async function onFunctionCalls(functions = []) {
    for (const f of functions) {
      if (f.client_side === false) continue // Deepgram runs server-side functions itself
      let args
      try {
        args = f.arguments ? JSON.parse(f.arguments) : {}
      } catch {
        args = {}
      }
      let result
      try {
        result = await hooks.functionCall({ name: f.name, args, context })
      } catch (err) {
        log('voice: action failed', err?.code ?? err?.message)
        result = { content: 'Sorry, that did not work. Offer to take a message so the team can call back.' }
      }
      if (done || cancelled.has(f.id)) continue
      send(agent, { type: 'FunctionCallResponse', id: f.id, name: f.name, content: String(result?.content ?? '') })
      if (result?.after === 'hangup' || result?.after === 'transfer') {
        after = result.after
        hangupTimer = setTimeout(runAfter, hangupTimeoutMs) // in case the last words never finish playing
      }
    }
  }

  function onAgentMessage(data, isBinary) {
    if (done) return
    if (isBinary) {
      send(twilio, { event: 'media', streamSid, media: { payload: Buffer.from(data).toString('base64') } })
      return
    }
    let msg
    try {
      msg = JSON.parse(data.toString())
    } catch {
      return
    }
    switch (msg.type) {
      case 'Welcome':
        send(agent, settings)
        break
      case 'SettingsApplied':
        ready = true
        for (const frame of queued.splice(0)) send(agent, frame)
        break
      case 'UserStartedSpeaking':
        send(twilio, { event: 'clear', streamSid })
        break
      case 'ConversationText':
        if (msg.content) transcript.push({ role: msg.role === 'user' ? 'caller' : 'agent', text: String(msg.content).slice(0, 1000) })
        break
      case 'FunctionCallRequest':
        onFunctionCalls(msg.functions)
        break
      case 'FunctionCallCancelled':
        for (const f of msg.functions ?? []) cancelled.add(f.id)
        break
      case 'AgentAudioDone':
        // Twilio sends the mark back once the agent's last words have played to the caller.
        if (after) send(twilio, { event: 'mark', streamSid, mark: { name: AFTER_MARK } })
        break
      case 'Warning':
        log(`voice: agent warning ${msg.code ?? ''}`)
        break
      case 'Error':
        fail(`agent_error:${msg.code ?? 'unknown'}`)
        break
      default:
        break
    }
  }

  async function onStart(start) {
    streamSid = start?.streamSid ?? null
    const setup = await Promise.resolve(hooks.start({ callSid: start?.callSid ?? null, streamSid, parameters: start?.customParameters ?? {} })).catch(() => null)
    if (!setup || done) {
      try {
        twilio.close()
      } catch {
        /* closed */
      }
      return
    }
    settings = setup.settings
    context = { ...setup.context, streamSid }
    agent = openAgent()
    agent.on('message', onAgentMessage)
    agent.on('error', () => fail('agent_unreachable'))
    agent.on('close', () => {
      if (!done) fail('agent_closed')
    })
    keepAlive = setInterval(() => send(agent, { type: 'KeepAlive' }), keepAliveMs)
    startTimeLimit()
  }

  twilio.on('message', (raw) => {
    if (done) return
    let msg
    try {
      msg = JSON.parse(raw.toString())
    } catch {
      return
    }
    if (msg.event === 'start') onStart(msg.start)
    else if (msg.event === 'media' && msg.media?.payload) {
      const frame = Buffer.from(msg.media.payload, 'base64')
      if (ready) send(agent, frame)
      else if (queued.length < MAX_QUEUED_FRAMES) queued.push(frame)
    } else if (msg.event === 'dtmf' && msg.dtmf?.digit === '0' && ready && !after) {
      send(agent, { type: 'InjectUserMessage', content: PRESSED_ZERO })
    } else if (msg.event === 'mark' && msg.mark?.name === AFTER_MARK) runAfter()
    else if (msg.event === 'stop') finish('caller_hung_up')
  })
  twilio.on('close', () => finish('caller_hung_up'))
  twilio.on('error', () => finish('stream_error'))

  return { get transcript() { return [...transcript] }, finish }
}

/**
 * Accepts Media Stream sockets on `path` of an existing HTTP server (the API's), one call each.
 * Returns a function that stops accepting new calls.
 */
export function attachVoiceStream(server, { path, openAgent, hooks, maxCallMs, log = () => {} }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 })
  const onUpgrade = (request, socket, head) => {
    const url = (request.url ?? '').split('?')[0]
    if (url !== path) return
    wss.handleUpgrade(request, socket, head, (ws) => runCall({ twilio: ws, openAgent, hooks, maxCallMs, log }))
  }
  server.on('upgrade', onUpgrade)
  return () => {
    server.off('upgrade', onUpgrade)
    for (const client of wss.clients) client.terminate()
    wss.close()
  }
}
