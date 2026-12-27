import { useEffect, useRef, useState } from 'react'
import { FREE_DEMOS } from '@pulse/shared/siteCopy/freeDemos.js'
import { greeting, reply } from '@pulse/shared/siteCopy/demoAgent.js'
import mark from '../../../assets/deskavo-mark.svg'
import { cx } from '../../../lib/cx.js'
import { useHydrated } from '../../../lib/useHydrated.js'
import { BookingCard } from './BookingCard.jsx'

// Chat with Deskavo's own assistant, as the website widget or on WhatsApp (drawn as a phone, the
// way WhatsApp looks). The demo agent (packages/shared/siteCopy/demoAgent.js) answers in the
// browser, remembers the business and a booking in progress, and costs nothing. Messages, names
// and numbers stay in this page and are gone on reload.

const LIMIT = 30 // messages a visit, so the demo stays a demo
const now = () => new Date().toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' })

function useChat() {
  const [messages, setMessages] = useState(() => [{ me: false, text: greeting().text, at: now() }])
  const [chips, setChips] = useState(() => greeting().chips)
  const [typing, setTyping] = useState(false)
  const memory = useRef(greeting().ctx)
  const timer = useRef(0)
  useEffect(() => () => clearTimeout(timer.current), [])
  const send = (text) => {
    const sent = messages.filter((m) => m.me).length
    setMessages((m) => [...m, { me: true, text, at: now() }])
    setChips([])
    setTyping(true)
    timer.current = setTimeout(() => {
      if (sent + 1 >= LIMIT) {
        setMessages((m) => [...m, { me: false, text: 'That’s the end of this demo. Tap Request a demo to see Deskavo for your business.', at: now() }])
      } else {
        const r = reply(memory.current, text)
        memory.current = r.ctx
        setMessages((m) => [...m, { me: false, text: r.text, at: now() }, ...(r.card ? [{ me: false, card: r.card, at: now() }] : [])])
        setChips(r.chips)
      }
      setTyping(false)
    }, 750)
  }
  return { messages, typing, send, chips }
}

/** Tap-to-answer buttons under the agent's last message. */
function Chips({ chips, onSend, className }) {
  if (!chips.length) return null
  return (
    <div className={cx('flex flex-wrap gap-1.5', className)}>
      {chips.map((c) => (
        <button key={c} type="button" onClick={() => onSend(c)} className="min-h-11 rounded-pill border-[0.5px] border-blue/40 bg-page px-3 text-[12.5px] text-blue-ink hover:bg-soft focus-visible:outline-2 focus-visible:outline-blue">
          {c}
        </button>
      ))}
    </div>
  )
}

function Composer({ id, label, placeholder, disabled, onSend, className, inputClass, buttonClass, children }) {
  const [draft, setDraft] = useState('')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const text = draft.trim()
        if (!text || disabled) return
        setDraft('')
        onSend(text)
      }}
      className={cx('flex items-center gap-2', className)}
    >
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className={cx('flex min-w-0 flex-1 items-center gap-2', inputClass)}>
        {children}
        <input id={id} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={200} placeholder={placeholder} className="h-11 min-w-0 flex-1 rounded-pill bg-transparent px-2 text-[16px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue" />
      </div>
      <button type="submit" aria-label="Send" disabled={!draft.trim() || disabled} className={cx('grid shrink-0 place-items-center rounded-pill text-white disabled:opacity-60', buttonClass)}>
        <svg viewBox="0 0 24 24" className="size-[18px]" fill="currentColor" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6 3.3 10l12.6 2-12.6 2z" /></svg>
      </button>
    </form>
  )
}

function useScrollToEnd(dep) {
  const ref = useRef(null)
  useEffect(() => {
    // At once: a smooth scroll stops half way when a phone's keyboard opens or closes, and hides the answer.
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight
  }, [dep])
  return ref
}

/** The website widget, as it sits on a business's site. */
export function WebsiteChat() {
  const { messages, typing, send, chips } = useChat()
  const list = useScrollToEnd(`${messages.length}${typing}${chips.length}`)
  return (
    <section id="website-demo" aria-label={`${FREE_DEMOS.website} demo`} className="scroll-mt-24 flex flex-col rounded-[28px] bg-page p-6 shadow-[0_30px_60px_-40px_rgb(20_19_66/0.3)]">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold text-text-strong">{FREE_DEMOS.website}</h3>
        <span className="rounded-pill bg-mint px-2.5 py-1 text-xs font-semibold text-booked-ink">{FREE_DEMOS.live}</span>
      </div>
      <div className="mt-4 flex flex-1 flex-col overflow-hidden rounded-[22px] border-[0.5px] border-line-3">
        <p className="flex items-center gap-2.5 bg-navy px-4 py-3 text-white">
          <span className="grid size-8 place-items-center rounded-pill bg-page"><img src={mark} alt="" width="46" height="56" className="h-4 w-auto" /></span>
          <span>
            <span className="block text-sm font-semibold">Deskavo assistant</span>
            <span className="block text-[11px] opacity-70">AI · answers from approved information</span>
          </span>
        </p>
        <ul ref={list} aria-live="polite" className="flex h-[26rem] flex-col gap-2 overflow-y-auto p-4 text-sm">
          {messages.map((m, i) =>
            m.card ? (
              <li key={i} className="self-start">
                <BookingCard booking={m.card} />
              </li>
            ) : (
              <li key={i} className={cx('agent-in max-w-[82%] px-3.5 py-2.5 leading-relaxed', m.me ? 'self-end rounded-[16px] rounded-br-[4px] bg-navy text-white' : 'self-start rounded-[16px] rounded-bl-[4px] bg-soft')}>
                {m.text}
              </li>
            ),
          )}
          {typing && <li className="self-start rounded-[16px] bg-soft px-3.5 py-2.5 text-text-2">Deskavo is typing…</li>}
          {!typing && chips.length > 0 && (
            <li>
              <Chips chips={chips} onSend={send} />
            </li>
          )}
        </ul>
        <Composer
          id="website-demo-input"
          label="Message Deskavo"
          placeholder="Type a message"
          disabled={typing}
          onSend={send}
          className="border-t-[0.5px] border-line-3 p-3"
          inputClass="min-h-11 rounded-pill border-[0.5px] border-line-3 px-4 text-sm"
          buttonClass="size-11 bg-blue"
        />
      </div>
    </section>
  )
}

const Tick = () => (
  <svg viewBox="0 0 18 12" className="wa-tick inline size-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" aria-label="Read" role="img">
    <path d="M1 6.5 4 9.5 10 2.5M7 9.5 13 2.5" />
  </svg>
)

/** WhatsApp on a phone: header, wallpaper, bubbles with times and ticks, the message bar. */
export function WhatsAppChat() {
  const hydrated = useHydrated() // the ready-made page does not know the visitor's time
  const { messages, typing, send, chips } = useChat()
  const list = useScrollToEnd(`${messages.length}${typing}${chips.length}`)
  return (
    <section id="whatsapp-demo" aria-label={`${FREE_DEMOS.whatsapp} demo`} className="scroll-mt-24 flex flex-col items-center rounded-[28px] bg-page p-6 shadow-[0_30px_60px_-40px_rgb(20_19_66/0.3)]">
      <div className="flex w-full items-center justify-between">
        <h3 className="text-lg font-semibold text-text-strong">{FREE_DEMOS.whatsapp}</h3>
        <span className="rounded-pill bg-mint px-2.5 py-1 text-xs font-semibold text-booked-ink">{FREE_DEMOS.live}</span>
      </div>
      <div className="wa-phone mt-4 w-full max-w-[20rem] rounded-[44px] p-2.5">
        <div className="wa-wall relative flex h-[33rem] flex-col overflow-hidden rounded-[36px]">
          <div aria-hidden="true" className="wa-notch absolute top-2 left-1/2 z-10 h-5 w-24 -translate-x-1/2 rounded-pill" />
          <div className="wa-head flex items-center gap-2 px-3 pt-9 pb-2.5 text-white">
            <svg viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
            <span className="grid size-9 shrink-0 place-items-center rounded-pill bg-page"><img src={mark} alt="" width="46" height="56" className="h-4 w-auto" /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-semibold">Deskavo</span>
              <span className="block text-[11px] opacity-85">{typing ? 'typing…' : 'online'}</span>
            </span>
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="2.5" y="6.5" width="13" height="11" rx="2" /><path d="M15.5 10.5 21 7.5v9l-5.5-3" /></svg>
            <svg viewBox="0 0 24 24" className="ml-3 size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M5 3.5h3.5l1.5 4-2 1.5a11 11 0 0 0 5 5l1.5-2 4 1.5V17a2 2 0 0 1-2 2A15 15 0 0 1 3 5.5a2 2 0 0 1 2-2z" /></svg>
          </div>
          <ul ref={list} aria-live="polite" className="flex flex-1 flex-col gap-1.5 overflow-y-auto px-2.5 py-3 text-[13.5px]">
            <li className="wa-note mb-1 self-center rounded-[7px] px-2 py-0.5 text-[11px]">Today</li>
            {messages.map((m, i) =>
              m.card ? (
                <li key={i} className="self-start">
                  <BookingCard booking={m.card} className="max-w-[15rem]" />
                </li>
              ) : (
                <li key={i} className={cx('agent-in max-w-[82%] px-2.5 pt-1.5 pb-1 leading-snug shadow-[0_1px_0.5px_rgb(0_0_0/0.13)]', m.me ? 'wa-out self-end rounded-[9px] rounded-tr-[2px]' : 'self-start rounded-[9px] rounded-tl-[2px] bg-page')}>
                  {m.text}
                  <span className="ml-2 inline-flex translate-y-0.5 items-center gap-0.5 float-right pt-1 text-[10px] text-text-2">
                    {hydrated && m.at} {m.me && <Tick />}
                  </span>
                </li>
              ),
            )}
            {!typing && chips.length > 0 && (
              <li>
                <Chips chips={chips} onSend={send} className="justify-end" />
              </li>
            )}
          </ul>
          <Composer
            id="whatsapp-demo-input"
            label="Message Deskavo on WhatsApp"
            placeholder="Message"
            disabled={typing}
            onSend={send}
            className="px-2 pb-3"
            inputClass="min-h-11 rounded-pill bg-page px-3.5 text-[14px] text-text"
            buttonClass="wa-send size-11"
          >
            <svg viewBox="0 0 24 24" className="size-5 shrink-0 text-text-2" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01" /></svg>
          </Composer>
        </div>
      </div>
    </section>
  )
}
