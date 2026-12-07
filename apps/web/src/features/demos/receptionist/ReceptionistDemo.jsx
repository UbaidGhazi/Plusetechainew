import { useEffect, useRef, useState } from 'react'
import { buttonClasses } from '../../../components/ui/buttonStyles.js'
import { cx } from '../../../lib/cx.js'
import { DemoChatPanel } from '../DemoChatPanel.jsx'
import { DemoUsageMeter } from '../DemoUsageMeter.jsx'
import { InboxPanel } from '../InboxPanel.jsx'
import { SampleBanner } from '../SampleBanner.jsx'
import { BANNERS, BUSINESSES, DEMO_ALLOWANCE, businessById } from '../demoData.js'
import { demoReply } from '../website/replySource.js'
import { advance, answered, callMinutes, formatNumber, scriptedCallReply, startCall } from './callEngine.js'
import { SampleCallPlayer } from './SampleCallPlayer.jsx'
import { canListen, canSpeak, listenOnce, speak, stopSpeaking } from './speech.js'

// /solutions/ai-receptionist/demo: a sample call to a line shared by two sample businesses.
//   1. A keypad menu (not AI): press 1 or 2, by button or key. Two misses end the call, and
//      nothing is collected.
//   2. The AI receptionist says it is an AI, answers from that business's approved FAQs only, and
//      takes a callback request (name, number, reason) for anything else.
//   3. The callback request shows up only in that business's inbox; the call's minutes go on that
//      business's sample meter (100 minutes, alert at 80).
// The caller types, or speaks when the browser can. Replies are read aloud unless muted. Answers
// come from POST /api/demo/chat when the API is there, otherwise from the scripted matching.
// Nothing leaves the browser except the question text sent to that endpoint.

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#']
// Sample starting usage: the auto shop is close to its 80% alert, so one call shows it.
const START_USED = { realty: DEMO_ALLOWANCE.startUsed, auto: 79 }
const LISTEN_ERRORS = {
  denied: 'The microphone is blocked. Allow it in your browser, or type instead.',
  'no-speech': "Didn't catch anything. Try again, or type instead.",
  failed: "Speaking didn't work in this browser. Please type instead.",
}
const SOURCE = { model: 'AI model picks the approved FAQ', rule: 'callback request by rule', scripted: 'scripted sample matching', server: 'reply limit reached' }

export default function ReceptionistDemo({ getReply = demoReply, replyDelay = 700, pace }) {
  const [call, setCall] = useState(null)
  const [messages, setMessages] = useState([])
  const [typing, setTyping] = useState(false)
  const [inbox, setInbox] = useState({ realty: [], auto: [] })
  const [used, setUsed] = useState(START_USED)
  const [muted, setMuted] = useState(false)
  const [listening, setListening] = useState(false)
  const [listenError, setListenError] = useState(null)
  const [source, setSource] = useState(null)
  const nextId = useRef(1)
  const callRef = useRef(null)
  const session = useRef(null)
  const pickedAt = useRef(0)
  const stopListening = useRef(null)
  const input = useRef(null)
  const mutedRef = useRef(false)
  const speech = canSpeak()
  const mic = canListen()

  const live = call && call.stage !== 'ended'
  const business = call?.businessId ? businessById(call.businessId) : null

  // Stop talking and listening when the page closes.
  useEffect(
    () => () => {
      stopSpeaking()
      stopListening.current?.()
    },
    [],
  )
  // Back to the question box after each reply.
  useEffect(() => {
    if (live && !typing && call.stage !== 'menu') input.current?.focus()
  }, [live, typing, call?.stage])

  const add = (from, text, note) => ({ id: nextId.current++, from, text, note })

  function say(lines, from) {
    setMessages((m) => [...m, ...lines.map((t) => add(from, t, from === 'menu' ? 'Phone menu' : 'AI receptionist'))])
    if (!mutedRef.current) lines.forEach((t) => speak(t))
  }

  function begin() {
    stopSpeaking()
    const c = startCall()
    session.current = crypto.randomUUID()
    callRef.current = c
    setCall(c)
    setSource(null)
    setListenError(null)
    setMessages([add('system', 'Call started · Sample receptionist line')])
    say(c.say, 'menu')
  }

  function finish(c) {
    const minutes = c.businessId ? callMinutes(Date.now() - pickedAt.current) : 0
    if (c.businessId) setUsed((u) => ({ ...u, [c.businessId]: u[c.businessId] + minutes }))
    if (c.outcome === 'callback') {
      const item = {
        id: `CB-${nextId.current++}`,
        name: c.caller.name,
        number: formatNumber(c.caller.number),
        reason: c.caller.reason,
        receivedAt: 'Just now',
        status: 'New',
      }
      setInbox((all) => ({ ...all, [c.businessId]: [item, ...all[c.businessId]] }))
    }
    const end = c.outcome === 'callback' ? 'Callback request sent to the inbox' : 'Nothing was collected'
    setMessages((m) => [...m, add('system', `Call ended · ${end}${minutes ? ` · ${minutes} min` : ''}`)])
  }

  async function handle(text, shown = text) {
    const current = callRef.current
    if (!current || current.stage === 'ended' || typing) return
    stopSpeaking()
    setMessages((m) => [...m, add('visitor', shown)])
    let next = advance(current, text)
    callRef.current = next
    setCall(next)
    if (next.needsAnswer) {
      const pending = next
      setTyping(true)
      let reply
      try {
        reply = await getReply(text, {
          delay: replyDelay,
          sessionId: session.current,
          request: { mode: 'receptionist', businessId: next.businessId },
          fallback: scriptedCallReply(next.businessId),
        })
      } catch {
        reply = { kind: 'handoff', source: 'scripted' }
      }
      // Hung up (or a new call) while the answer was on its way: drop it.
      if (callRef.current !== pending) return
      setTyping(false)
      if (reply.source) setSource(reply.source)
      next = answered(next, reply)
      callRef.current = next
      setCall(next)
    }
    if (current.stage === 'menu' && next.stage === 'faq') pickedAt.current = Date.now()
    say(next.say, next.stage === 'menu' || (current.stage === 'menu' && next.stage === 'ended') ? 'menu' : 'assistant')
    if (next.stage === 'ended') finish(next)
  }

  // Keys 1-9, 0, * and # work as the keypad while the menu is playing (not while typing).
  useEffect(() => {
    if (call?.stage !== 'menu') return
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !KEYS.includes(e.key)) return
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return
      e.preventDefault()
      handle(e.key, `(presses ${e.key})`)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })

  function hangUp() {
    stopSpeaking()
    stopListening.current?.()
    const c = { ...callRef.current, stage: 'ended', outcome: callRef.current.outcome ?? 'hung-up', caller: {} }
    callRef.current = c
    setCall(c)
    setTyping(false)
    finish(c)
  }

  function toggleMute() {
    if (!muted) stopSpeaking()
    mutedRef.current = !muted
    setMuted(!muted)
  }

  function listen() {
    if (listening) {
      stopListening.current?.()
      return
    }
    stopSpeaking()
    setListenError(null)
    setListening(true)
    stopListening.current = listenOnce({
      onText: (text) => handle(text),
      onError: (reason) => setListenError(LISTEN_ERRORS[reason]),
      onEnd: () => setListening(false),
    })
  }

  const keypad = call?.stage === 'menu' && (
    <div className="p-4">
      <p className="text-sm text-text-2">Phone menu, not AI. Press a key, or use the keys on your keyboard.</p>
      <div role="group" aria-label="Phone keypad" className="mx-auto mt-3 grid max-w-64 grid-cols-3 gap-2">
        {KEYS.map((k) => {
          const b = BUSINESSES.find((x) => x.key === k)
          return (
            <button
              key={k}
              type="button"
              onClick={() => handle(k, `(presses ${k})`)}
              disabled={typing}
              aria-label={b ? `${k}, ${b.name}` : k}
              className={cx(
                'a-colors flex min-h-12 flex-col items-center justify-center rounded-control border border-line-2 font-mono text-lg font-semibold text-text-strong hover:bg-soft-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue disabled:opacity-50',
                b && 'border-blue bg-blue-tint',
              )}
            >
              {k}
              {b && <span aria-hidden="true" className="font-sans text-[10px] font-medium text-blue-ink">{b.name.replace('Sample ', '')}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )

  const ended = call?.stage === 'ended' && (
    <div className="flex flex-wrap items-center justify-between gap-3 p-4">
      <p className="text-sm text-text-2">
        {call.outcome === 'callback'
          ? `The callback request is in the ${businessById(call.businessId).name} inbox.`
          : 'The call ended. Nothing was collected.'}
      </p>
      <button type="button" onClick={begin} className={buttonClasses()}>
        Call again
      </button>
    </div>
  )

  const idle = !call && (
    <div className="p-4">
      <p className="text-sm text-text-2">Start a sample call to the shared line. You can type or speak as the caller.</p>
      <button type="button" onClick={begin} className={buttonClasses({ className: 'mt-3' })}>
        Start the sample call
      </button>
    </div>
  )

  const headerActions = (
    <div className="flex items-center gap-2">
      {speech && (
        <button
          type="button"
          onClick={toggleMute}
          aria-pressed={muted}
          className="a-colors inline-flex min-h-11 items-center rounded-control bg-dark-3 px-3 text-xs font-medium text-white hover:bg-dark-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white aria-pressed:bg-page aria-pressed:text-text-strong"
        >
          Mute
        </button>
      )}
      {live && (
        <button
          type="button"
          onClick={hangUp}
          className="a-colors inline-flex min-h-11 items-center rounded-control bg-danger px-3 text-xs font-medium text-white hover:bg-danger/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Hang up
        </button>
      )}
    </div>
  )

  return (
    <div className="space-y-6">
      <SampleBanner>{BANNERS.call}</SampleBanner>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
        <div className="space-y-3">
          <DemoChatPanel
            title={business ? `Call · ${business.name}` : 'Call · Sample receptionist line'}
            badge={!call || call.stage === 'menu' ? 'Phone menu · not AI' : 'AI receptionist'}
            messages={messages}
            typing={typing}
            typingLabel="The receptionist is answering"
            onSend={live && call.stage !== 'menu' ? (t) => handle(t) : undefined}
            inputRef={input}
            inputLabel="What you say to the receptionist"
            placeholder={call?.stage === 'number' ? 'Callback number, e.g. 555 010 0123' : 'Type what you would say'}
            disabled={typing}
            mine="visitor"
            who={{ visitor: 'Caller (you)', assistant: 'AI receptionist', menu: 'Phone menu' }}
            bubbles={{ menu: 'bg-soft-2 text-text' }}
            headerActions={headerActions}
            footer={keypad || ended || idle || null}
            logClassName="max-h-[32rem] min-h-[18rem]"
          />

          {live && call.stage !== 'menu' && mic && (
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={listen} disabled={typing} aria-pressed={listening} className={buttonClasses({ variant: 'secondary' })}>
                <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4">
                  <rect x="5.5" y="1.5" width="5" height="8" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
                  <path d="M3 7.5a5 5 0 0 0 10 0M8 12.5v2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                </svg>
                {listening ? 'Listening… tap to stop' : 'Speak instead'}
              </button>
              <p className="min-w-0 flex-1 text-xs text-text-2">Your browser may send your speech to its own provider to turn it into text. Typing works too.</p>
            </div>
          )}
          {listenError && (
            <p role="alert" className="text-sm text-danger">
              {listenError}
            </p>
          )}
          {source && <p className="text-sm text-text-2">Answers: {SOURCE[source] ?? SOURCE.scripted}</p>}
        </div>

        <div className="space-y-4">
          {BUSINESSES.map((b) => (
            <div key={b.id} className="space-y-3">
              <InboxPanel businessName={b.name} items={inbox[b.id]} />
              <DemoUsageMeter used={used[b.id]} businessName={b.name} />
            </div>
          ))}
        </div>
      </div>

      <SampleCallPlayer muted={muted || !speech} pace={pace} />
    </div>
  )
}
