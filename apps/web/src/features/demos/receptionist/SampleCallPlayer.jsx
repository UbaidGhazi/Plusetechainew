import { useEffect, useRef, useState } from 'react'
import { buttonClasses } from '../../../components/ui/buttonStyles.js'
import { cx } from '../../../lib/cx.js'
import { SAMPLE_CALL, SPEAKERS } from './callEngine.js'
import { speak, stopSpeaking } from './speech.js'

// "Hear a sample call": a pre-written call played line by line, with a caption for the line being
// read and the transcript so far. Read aloud unless muted; when silent, each line stays up long
// enough to read. Play / pause, and play again at the end. Sample data.

export function SampleCallPlayer({ muted, pace = 55 }) {
  const [index, setIndex] = useState(-1) // the line being played; -1 before the start
  const [playing, setPlaying] = useState(false)
  const timer = useRef(null)
  const done = index >= SAMPLE_CALL.length - 1 && !playing
  const line = index >= 0 ? SAMPLE_CALL[Math.min(index, SAMPLE_CALL.length - 1)] : null

  // Play the current line, then move on to the next one.
  useEffect(() => {
    if (!playing || index < 0) return
    let finished = false
    const nextLine = () => {
      if (finished) return
      finished = true
      clearTimeout(timer.current)
      timer.current = setTimeout(() => {
        if (index >= SAMPLE_CALL.length - 1) setPlaying(false)
        else setIndex(index + 1)
      }, pace * 6)
    }
    const { text } = SAMPLE_CALL[index]
    const readMs = Math.max(pace * 30, text.length * pace)
    if (muted) {
      timer.current = setTimeout(nextLine, readMs)
    } else {
      speak(text, nextLine)
      // Some browsers never report the end of speech; move on anyway.
      timer.current = setTimeout(nextLine, readMs * 2 + 2000)
    }
    return () => {
      finished = true
      clearTimeout(timer.current)
    }
  }, [playing, index, muted, pace])

  useEffect(() => () => stopSpeaking(), [])

  function toggle() {
    stopSpeaking()
    if (playing) {
      setPlaying(false)
      return
    }
    if (done || index < 0) setIndex(0)
    setPlaying(true)
  }

  const label = playing ? 'Pause' : done ? 'Play again' : index < 0 ? 'Play sample call' : 'Resume'

  return (
    <section id="sample-call" aria-labelledby="sample-call-title" className="scroll-mt-24 rounded-[20px] border-[0.5px] border-line-2 bg-page p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="sample-call-title" className="text-xl font-semibold tracking-[-0.02em] text-text-strong">
            Hear a sample call
          </h2>
          <p className="mt-1 text-sm text-text-2">A pre-written after-hours call to Sample Auto Shop that ends as a callback request. Sample data.</p>
        </div>
        <button type="button" onClick={toggle} className={buttonClasses()}>
          <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4">
            {playing ? <path d="M5 3.5v9M11 3.5v9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /> : <path d="M5 3l8 5-8 5z" fill="currentColor" />}
          </svg>
          {label}
        </button>
      </div>

      {/* Caption for the line being played */}
      <div aria-live="polite" className="mt-4 min-h-24 rounded-[14px] bg-dark-1 px-4 py-3 text-white">
        {line ? (
          <p>
            <span className="block text-xs font-medium text-white/70">{SPEAKERS[line.who]}</span>
            <span className="mt-1 block text-base md:text-lg">{line.text}</span>
          </p>
        ) : (
          <p className="text-sm text-white/70">Captions show here while the call plays.</p>
        )}
      </div>

      {index >= 0 && (
        <ol aria-label="Sample call transcript" className="mt-4 space-y-1.5 text-sm">
          {SAMPLE_CALL.slice(0, index + 1).map((l, i) => (
            <li key={i} className={cx('a-reveal', i === index && playing ? 'text-text-strong' : 'text-text-2')}>
              <span className="font-medium">{SPEAKERS[l.who]}:</span> {l.text}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
