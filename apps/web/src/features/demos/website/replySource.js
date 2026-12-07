import { CHAT_COPY, scriptedReply } from './chatEngine.js'

// Where the website and receptionist demos' replies come from: POST /api/demo/chat when the API is
// there (the server holds the model key and counts replies), otherwise the scripted answers in the
// browser. The live website has no API yet, so it always uses the scripted answers.

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * { kind: 'answer' | 'handoff' | 'limit', text, source: 'model' | 'scripted' | 'rule' | 'server' }
 * @param request   extra body fields, e.g. { mode: 'receptionist', businessId }
 * @param fallback  (message) => { kind, text } when the API is not there
 */
export async function demoReply(message, { sessionId, delay = 0, request = { mode: 'website' }, fallback = scriptedReply } = {}) {
  const started = Date.now()
  let result
  try {
    const res = await fetch('/api/demo/chat', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...request, sessionId, message }),
    })
    if (!res.ok) throw new Error(`demo chat ${res.status}`)
    const body = await res.json()
    if (body.state === 'ok') result = { kind: 'answer', text: body.reply, source: body.source }
    else if (body.state === 'handoff') result = { kind: 'handoff', text: CHAT_COPY.handoff, source: body.source }
    else if (body.state === 'limit') result = { kind: 'limit', source: body.source }
    else throw new Error('unexpected demo chat reply')
  } catch {
    result = { ...fallback(message), source: 'scripted' }
  }
  // Keep the typing dots up for a moment, so a fast answer doesn't flash.
  const left = delay - (Date.now() - started)
  if (left > 0) await wait(left)
  return result
}
