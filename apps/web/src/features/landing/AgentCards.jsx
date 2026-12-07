import { useEffect, useRef, useState } from 'react'
import { cx } from '../../lib/cx.js'
import { useLoop } from './useLoop.js'

// Three small macOS windows set round the hero's dashboard, playing the assistants' work on a loop:
// a website chat, a follow-up check and a phone call. They stay still; only their contents move.
// Decoration only (aria-hidden): the dashboard carries the image label. Shown from 1024 px, over the
// dashboard's edges; phones and tablets get the single assistant window in Hero.jsx instead.

export function AgentCards() {
  const ref = useRef(null)
  const { step, visible } = useLoop(ref, 6, 1700)

  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 hidden text-left lg:block"
    >
      <MacWindow className="lg:absolute lg:top-[12%] lg:left-0 lg:w-[18%]">
        <ChatAgent step={step} />
      </MacWindow>
      <MacWindow dark className="lg:absolute lg:top-[50%] lg:left-[3%] lg:z-20 lg:w-[23%]">
        <FollowUpAgent step={step} />
      </MacWindow>
      <MacWindow className="lg:absolute lg:top-[24%] lg:right-0 lg:z-20 lg:w-[20%]">
        <PhoneAgent step={step} live={visible} />
      </MacWindow>
    </div>
  )
}

/** A macOS window: light grey frame, traffic lights, white rounded content. */
export function MacWindow({ dark, large, className, children }) {
  return (
    <div
      className={cx(
        'overflow-hidden border-[0.5px] shadow-[0_24px_60px_-30px_rgb(76_29_149/0.4),0_2px_6px_rgb(16_17_18/0.04)]',
        large ? 'rounded-[16px] p-2' : 'rounded-[13px] p-1.5',
        dark ? 'border-dark-4 bg-dark-2' : 'border-line-4 bg-soft',
        className,
      )}
    >
      <div className={cx('flex gap-1.5', large ? 'px-2 pt-1 pb-2.5' : 'px-1.5 pt-0.5 pb-2')}>
        <span className={cx('win-dot-close rounded-pill', large ? 'size-3' : 'size-2.5')} />
        <span className={cx('win-dot-min rounded-pill', large ? 'size-3' : 'size-2.5')} />
        <span className={cx('win-dot-max rounded-pill', large ? 'size-3' : 'size-2.5')} />
      </div>
      <div className={cx('overflow-hidden border-[0.5px]', large ? 'rounded-[10px]' : 'rounded-[8px]', dark ? 'border-dark-4 bg-dark-1' : 'border-line-3 bg-page')}>
        {children}
      </div>
    </div>
  )
}

/* ---------- The three working assistants ---------- */

function Typing() {
  return (
    <span className="inline-flex gap-1 rounded-[10px] bg-soft-2 px-2.5 py-1.5">
      {[0, 1, 2].map((i) => (
        <span key={i} className="agent-dot size-1 rounded-pill bg-muted" style={{ animationDelay: `${i * 150}ms` }} />
      ))}
    </span>
  )
}

function Bubble({ me, show, children }) {
  if (!show) return null
  return (
    <div className={cx('agent-in flex', me ? 'justify-start' : 'justify-end')}>
      <span className={cx('max-w-[88%] rounded-[10px] px-2.5 py-1.5', me ? 'bg-soft-2 text-text' : 'bg-dark-2 text-white')}>{children}</span>
    </div>
  )
}

/** Website chat: the assistant takes details and hands the question to staff, inventing nothing. */
function ChatAgent({ step }) {
  return (
    <div className="p-2.5 text-[12px] leading-snug">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-semibold text-text-strong"># website-chat</span>
        <span className="text-text-2">Assistant</span>
      </div>
      {/* Like a real chat, only the latest messages fit; older ones scroll away. */}
      <div className="flex h-40 flex-col gap-1.5 overflow-hidden">
        {[
          <Bubble key="q" show>Anything free Saturday morning?</Bubble>,
          step === 1 ? (
            <div key="t" className="agent-in flex"><Typing /></div>
          ) : (
            step >= 2 && <Bubble key="a" me show>I can’t confirm times, but I’ll pass this to the team. Your number?</Bubble>
          ),
          step >= 3 && <Bubble key="n" show>416-555-0182</Bubble>,
          step >= 4 && <Bubble key="thanks" me show>Thanks! Someone will call you today.</Bubble>,
          step >= 5 && <p key="done" className="agent-in text-[11px] font-medium text-booked-ink">✓ Lead created · front desk</p>,
        ]
          .filter(Boolean)
          .slice(-3)}
      </div>
    </div>
  )
}

const COMMAND = 'Find leads with no follow-up after 24 h and remind their owner.'

/** A follow-up check written like a terminal session. */
function FollowUpAgent({ step }) {
  const typed = step === 0 ? COMMAND.slice(0, 26) : COMMAND
  return (
    <div className="p-2.5 font-mono text-[11px] leading-relaxed text-white/85">
      <div className="rounded-[6px] bg-white/5 px-2 py-1.5">
        <span className="text-white/50">&gt; </span>
        {typed}
        {step === 0 && <span className="agent-caret ml-0.5 inline-block h-2.5 w-1 translate-y-0.5 bg-white/70" />}
      </div>
      <div className="mt-2 h-14 space-y-0.5">
        {step >= 2 && <p className="agent-in"><span className="agent-amber">●</span> Ran 3 checks</p>}
        {step >= 3 && <p className="agent-in text-white/60">  └ 2 leads → Front desk</p>}
        {step >= 4 && <p className="agent-in text-white/60">  └ 1 lead → Owner</p>}
      </div>
      <p className="agent-amber">{step >= 5 ? '✓ Reminders sent (4s)' : `⠿ Working… (${step + 1}s)`}</p>
      <div className="mt-2 rounded-[6px] border-[0.5px] border-white/15 px-2 py-1.5 text-white/40">&gt;</div>
      <div className="mt-2 border-t-[0.5px] border-white/10 pt-1.5 text-white/45">
        <span className="agent-lilac">▶▶ auto</span> · Deskavo assistant
      </div>
    </div>
  )
}

const LINES = [
  ['Caller', 'Hi, I’d like to book a cleaning next week.'],
  ['Assistant', 'I’ll take your details so the team can confirm.'],
]

/** Bar heights for the call's sound wave, redrawn a few times a second while on screen. */
function useWave(live, bars) {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!live) return
    const id = setInterval(() => setTick((t) => t + 1), 180)
    return () => clearInterval(id)
  }, [live])
  return Array.from({ length: bars }, (_, i) => 3 + Math.abs(Math.sin(i * 1.7 + tick * 0.9) * Math.cos(i * 0.6 - tick * 0.4)) * 17)
}

/** Phone receptionist: live call, transcript, callback request for staff. */
function PhoneAgent({ step, live }) {
  const seconds = 61 + step * 7
  const wave = useWave(live, 24)
  return (
    <div className="p-2.5 text-[12px] leading-snug">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-text-strong">Phone receptionist</span>
        <span className="flex items-center gap-1 font-mono text-[11px] text-danger">
          <span className="agent-rec size-1.5 rounded-pill bg-coral" />
          {String(Math.floor(seconds / 60)).padStart(2, '0')}:{String(seconds % 60).padStart(2, '0')}
        </span>
      </div>
      <div className="mt-2 flex h-8 items-center justify-center gap-[3px] rounded-[8px] bg-soft-2">
        {wave.map((h, i) => (
          <span key={i} className="w-[2px] rounded-pill bg-purple transition-[height] duration-150" style={{ height: `${h}px` }} />
        ))}
      </div>
      <div className="mt-2 flex gap-3 border-b-[0.5px] border-line-3 pb-1.5 text-[11px] text-text-2">
        <span>Call</span>
        <span className="font-medium text-text-strong">Transcript</span>
        <span>Details</span>
      </div>
      <div className="mt-2 h-36 space-y-1.5 overflow-hidden">
        {LINES.map(([who, text], i) =>
          step >= i + 1 ? (
            <div key={text} className="agent-in">
              <span className={cx('font-semibold', who === 'Caller' ? 'text-blue-ink' : 'text-assigned-ink')}>{who}</span>
              <p className="text-text-2">{text}</p>
            </div>
          ) : null,
        )}
        {step >= 4 && (
          <span className="agent-in inline-block rounded-[5px] bg-assigned-bg px-1.5 py-0.5 text-[11px] font-medium text-assigned-ink">
            Callback request sent to staff
          </span>
        )}
      </div>
    </div>
  )
}
