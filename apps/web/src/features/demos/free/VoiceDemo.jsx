import { useEffect, useRef, useState } from 'react'
import { FREE_DEMOS, VOICES } from '@pulse/shared/siteCopy/freeDemos.js'
import { CHIPS, newConversation, reply, voiceText } from '@pulse/shared/siteCopy/demoAgent.js'
import { cx } from '../../../lib/cx.js'
import { BookingCard } from './BookingCard.jsx'
import { canListen, listenOnce } from './speech.js'

// The free voice demo on /demos: a 3D carousel of Deskavo's four voices, run like a phone call.
// One tap starts the call: the voice says hello, then listens, answers and listens again, until the
// visitor taps End call or says goodbye (after two silences, answer buttons take over). The browser turns speech into text and
// the demo agent (packages/shared/siteCopy/demoAgent.js) picks the answer, remembering the business
// and a booking in progress; the answer plays as clips recorded once in that voice (public/demo-voice,
// scripts/record-demo-voices.js). No AI or speech service is called by Deskavo, so a call costs
// nothing. A finished booking shows as a demo card (never saved). Without speech recognition
// (e.g. Safari), answer buttons stand in; they also appear when the browser hears nothing for a
// while (iPhone recognition is unreliable). One audio element is unlocked by the Start call tap and
// reused for every clip, because iPhone browsers only play sound started by a tap.

const clip = (voice, id) => `/demo-voice/${voice}/${id}.mp3`
const QUIET_LIMIT = 2 // silences in a row before answer buttons take over
const TAP_AFTER_MS = 8000 // listening this long without words shows answer buttons

export function VoiceDemo() {
  const [index, setIndex] = useState(0)
  const [state, setState] = useState('idle') // idle | speaking | listening
  const [inCall, setInCall] = useState(false)
  const [said, setSaid] = useState('') // read to screen readers only
  const [note, setNote] = useState(null)
  const [card, setCard] = useState(null)
  const [draft, setDraft] = useState(null) // the request filling in, shown while the voice asks
  const [chips, setChips] = useState(CHIPS.start)
  const [taps, setTaps] = useState(false)
  const tapTimer = useRef(null)
  const audio = useRef(null)
  const stopListening = useRef(null)
  const call = useRef({ on: false, quiet: 0 })
  const memory = useRef(newConversation())
  const voice = VOICES[index]
  const listenable = canListen()

  function endCall() {
    call.current = { on: false, quiet: 0 }
    clearTimeout(tapTimer.current)
    audio.current?.pause()
    stopListening.current?.()
    setInCall(false)
    setState('idle')
  }
  useEffect(() => endCall, [])

  function listen() {
    if (!call.current.on || !listenable) return setState('idle')
    setState('listening')
    let heard = false
    clearTimeout(tapTimer.current)
    tapTimer.current = setTimeout(() => setTaps(true), TAP_AFTER_MS)
    stopListening.current = listenOnce({
      onText: (text) => {
        heard = true
        clearTimeout(tapTimer.current)
        call.current.quiet = 0
        answer(text)
      },
      onError: (why) => {
        if (why === 'denied') {
          setNote('Microphone is blocked. Allow it in your browser to talk.')
          endCall()
        }
      },
      onEnd: () => {
        if (heard || !call.current.on) return
        call.current.quiet += 1
        if (call.current.quiet < QUIET_LIMIT) return listen()
        clearTimeout(tapTimer.current)
        setTaps(true) // stop listening; the visitor answers by tapping (or ends the call)
      },
    })
  }

  /** Say the lines one after another, then listen again (or hang up after goodbye). */
  function play(ids, end = false) {
    stopListening.current?.()
    clearTimeout(tapTimer.current)
    audio.current?.pause()
    setSaid(`${voice.name}: ${ids.map((id) => voiceText(id, voice.name)).join(' ')}`)
    setState('speaking')
    const next = (i) => {
      if (!call.current.on) return
      if (i >= ids.length) return end ? endCall() : listen()
      const a = audio.current ?? new Audio()
      audio.current = a
      a.src = clip(voice.key, ids[i])
      a.onended = () => next(i + 1)
      a.onerror = () => next(i + 1)
      try {
        a.play()?.catch?.(() => next(i + 1))
      } catch {
        next(i + 1) // no audio here (old browser, tests)
      }
    }
    next(0)
  }

  function answer(text) {
    const r = reply(memory.current, text)
    memory.current = r.ctx
    setDraft(r.draft)
    if (r.card) setCard(r.card)
    setChips(r.chips.length ? r.chips : CHIPS.start)
    play(r.ids, r.end)
  }

  function startCall() {
    setNote(listenable ? null : FREE_DEMOS.noSpeech)
    call.current = { on: true, quiet: 0 }
    memory.current = newConversation()
    setCard(null)
    setDraft(null)
    setChips(CHIPS.start)
    setTaps(false)
    setInCall(true)
    audio.current = new Audio() // made inside the tap, so iPhone lets it play every clip of the call
    play(['greeting'])
  }

  const toggle = () => (inCall ? endCall() : startCall())
  const choose = (i) => {
    endCall()
    setSaid('')
    setIndex((i + VOICES.length) % VOICES.length)
  }

  const status = state === 'listening' ? FREE_DEMOS.listening : state === 'speaking' ? `${voice.name} is speaking…` : FREE_DEMOS.inCall

  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-sm text-text-2">{FREE_DEMOS.voiceTitle}</p>
      <div className="mt-2 flex items-center gap-1.5">
        <button type="button" onClick={() => choose(index - 1)} aria-label="Previous voice" className="voice-arrow">‹</button>
        <div className="voice-stage min-w-0 flex-1" role="group" aria-roledescription="carousel" aria-label="Voices">
          {VOICES.map((v, k) => {
            const d = ((k - index + VOICES.length + 1) % VOICES.length) - 1
            const place = d === 0 ? 'voice-card-on' : d === -1 ? 'voice-card-left' : d === 1 ? 'voice-card-right' : 'voice-card-away'
            return (
              <button
                key={v.key}
                type="button"
                aria-current={d === 0 ? 'true' : undefined}
                tabIndex={Math.abs(d) <= 1 ? 0 : -1}
                onClick={() => (d === 0 ? toggle() : choose(k))}
                className={cx('voice-card', place)}
              >
                <span className="sr-only">{d === 0 ? (inCall ? `End call with ${v.name}` : FREE_DEMOS.speak(v.name)) : `Choose ${v.name}`}. </span>
                <span className={cx('voice-swirl', `voice-swirl-${v.key}`, d === 0 && inCall && 'voice-swirl-live')}>
                  <span className="voice-play" aria-hidden="true">
                    {d === 0 && inCall ? (
                      <span className={cx('voice-dot', state === 'speaking' && 'voice-dot-speak')} />
                    ) : (
                      <svg viewBox="0 0 24 24" className="size-5" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                    )}
                  </span>
                </span>
                <span className="mt-5 text-[11px] tracking-[0.14em] text-text-2">DESKAVO</span>
                <span className="mt-1 text-[22px] font-semibold text-text-strong">{v.name}</span>
                <span className="text-[13px] text-text-2">{v.desc}</span>
              </button>
            )
          })}
        </div>
        <button type="button" onClick={() => choose(index + 1)} aria-label="Next voice" className="voice-arrow">›</button>
      </div>
      <div className="mt-3 flex justify-center gap-2" aria-hidden="true">
        {VOICES.map((v, k) => (
          <span key={v.key} className={cx('h-2 rounded-pill transition-all duration-300', k === index ? 'w-6 bg-navy' : 'w-2 bg-line-3')} />
        ))}
      </div>

      <button
        type="button"
        onClick={toggle}
        className={cx(
          'mt-6 inline-flex min-h-12 items-center gap-2 rounded-pill px-7 text-[15px] font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue',
          inCall ? 'call-hang' : 'bg-navy hover:bg-violet',
        )}
      >
        {inCall ? FREE_DEMOS.endCall : FREE_DEMOS.startCall(voice.name)}
      </button>
      {inCall && <p className="mt-3 text-sm text-text-2" aria-hidden="true">{status}</p>}
      {note && <p role="status" className="mt-1 text-[13px] text-due-ink">{note}</p>}
      <p className="sr-only" aria-live="polite">{said}</p>

      {/* Browsers that can't listen, or didn't hear anything: answer by tapping instead. */}
      {inCall && (!listenable || taps) && (
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {chips.map((c) => (
            <button key={c} type="button" onClick={() => answer(c)} className="min-h-11 rounded-pill border-[0.5px] border-line-3 bg-page px-3.5 text-[13px] text-text hover:bg-soft-2 focus-visible:outline-2 focus-visible:outline-blue">
              {c}
            </button>
          ))}
        </div>
      )}
      {card ? <BookingCard booking={card} className="mx-auto mt-5" /> : draft && <BookingCard booking={draft} draft className="mx-auto mt-5" />}
      <p className="mt-4 text-xs text-text-2">{FREE_DEMOS.speechNote}</p>
    </div>
  )
}
