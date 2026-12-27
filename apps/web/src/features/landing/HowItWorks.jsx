import { useEffect, useRef, useState } from 'react'
import { planByCode } from '@pulse/shared'
import { AgentIcon } from '../../components/BrandIcon.jsx'
import { cx } from '../../lib/cx.js'
import { HOW } from './content.js'
import { Reveal } from './Reveal.jsx'
import { useLoop } from './useLoop.js'

// "How it works" (website review, 16 Dec 2026): one sample request moving through the agents, as
// five cards in a row. The current step's card sits in the centre and its neighbours peek at the edges.
// The cards move sideways by themselves while the section is on screen, and the visitor can swipe them,
// drag them with the mouse or tap a number; page scrolling is left alone (changed 27 Dec 2026). It waits
// while someone is on it, has a pause button, and does not play with Reduce Motion on. The background
// runs from white through sky blue into deep navy. Each card's picture is an illustration with sample
// data, hidden from screen readers: the titles and texts carry the meaning.

const NEXT_MS = 4500 // how long a card stays: its picture has played by then
const HOLD_MS = 6000 // after a swipe or a tap, the cards wait this long before moving on

const Check = ({ className = 'size-3.5' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
)

const card = 'rounded-[18px] border-[0.5px] border-line-2 bg-page shadow-[0_18px_40px_-28px_rgb(16_17_18/0.45)]'

/** Step 1: the same evening, three channels. */
function SceneIn() {
  const rows = [
    {
      code: 'ai_receptionist',
      channel: 'Phone',
      who: 'Dana Lee',
      text: 'Hi, can I book a cleaning next week?',
      live: true,
    },
    {
      code: 'website_lead_desk',
      channel: 'Website chat',
      who: 'Visitor',
      text: 'Do you see new patients?',
    },
    {
      code: 'whatsapp_lead_desk_care',
      channel: 'WhatsApp',
      who: 'Noah Patel',
      text: 'Are you open on Saturday?',
    },
  ]
  return (
    <div className="space-y-3">
      {rows.map((r, i) => (
        <div key={r.channel} className={cx(card, 'how-pop flex items-start gap-3 p-3.5', `how-d${i}`)}>
          <span className={cx('how-agent grid size-9 shrink-0 place-items-center rounded-pill', `how-agent-${r.code}`)}>
            <AgentIcon code={r.code} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-xs text-text-2">
              <span className="font-medium text-text-strong">{r.channel}</span> · {r.who} · 9:40 p.m.
              {r.live && <span className="how-live ml-auto size-2 rounded-pill bg-blue" />}
            </p>
            <p className="mt-1 truncate text-sm text-text-strong">{r.text}</p>
          </div>
        </div>
      ))}
    </div>
  )
}

/** Step 2: an approved answer, then a lead. */
function SceneAnswer() {
  return (
    <div className={cx(card, 'how-pop overflow-hidden')}>
      <p className="flex items-center gap-2 border-b border-line-1 px-4 py-3 text-xs text-text-2">
        <span className="how-agent how-agent-website_lead_desk grid size-6 place-items-center rounded-pill">
          <AgentIcon code="website_lead_desk" className="size-3.5" />
        </span>
        <span className="font-medium text-text-strong">Sample Dental Clinic</span> · AI assistant
      </p>
      <div className="space-y-3 p-4">
        <p className="ml-auto w-fit max-w-[85%] rounded-[16px] bg-dark-1 px-3.5 py-2 text-sm text-white">Do you see new patients?</p>
        <div className="how-pop how-d1 max-w-[88%]">
          <p className="rounded-[16px] bg-soft-2 px-3.5 py-2 text-sm text-text-strong">Yes, the clinic welcomes new patients. Leave your name and a person will call you back.</p>
          <p className="mt-1.5 inline-flex items-center gap-1 rounded-pill bg-blue-tint px-2 py-0.5 text-[0.6875rem] font-medium text-blue-ink">
            <Check className="size-3" /> From your approved answers
          </p>
        </div>
        <p className="how-pop how-d2 flex items-center gap-2 rounded-[12px] border-[0.5px] border-line-2 px-3 py-2 text-xs text-text-2">
          <span className="how-agent how-agent-phone_web_lead_desk grid size-5 place-items-center rounded-pill">
            <Check className="size-3" />
          </span>
          Lead recorded: <span className="truncate font-medium text-text-strong">Dana Lee · Cleaning next week</span>
        </p>
      </div>
    </div>
  )
}

/** Step 3: one inbox, the new lead on top with an owner and a due time. */
function SceneRoute() {
  const rows = [
    {
      name: 'Dana Lee',
      channel: 'Phone',
      request: 'Cleaning next week',
      owner: 'Front desk',
      due: 'Tomorrow 9:00',
      fresh: true,
    },
    {
      name: 'Omar Haddad',
      channel: 'Phone',
      request: 'Callback after 5 pm',
      owner: 'Sam',
      due: 'Today 5:30 pm',
    },
    {
      name: 'Priya Nair',
      channel: 'WhatsApp',
      request: 'Quote for two rooms',
      owner: 'Front desk',
      due: 'Today 6:00 pm',
    },
  ]
  return (
    <div className={cx(card, 'how-pop overflow-hidden')}>
      <p className="flex items-center justify-between border-b border-line-1 px-4 py-3 text-xs text-text-2">
        <span>
          Inbox › <span className="font-medium text-text-strong">All leads</span>
        </span>
        <span>Sorted by due time</span>
      </p>
      <ul>
        {rows.map((r, i) => (
          <li key={r.name} className={cx('how-pop flex items-center gap-3 border-b border-line-1 px-4 py-3 last:border-0', `how-d${i}`, r.fresh && 'how-fresh')}>
            <span className="grid size-8 shrink-0 place-items-center rounded-pill bg-soft-2 text-xs font-semibold text-text-strong">
              {r.name
                .split(' ')
                .map((w) => w[0])
                .join('')}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-text-strong">
                {r.name} <span className="font-normal text-text-2">· {r.channel}</span>
              </p>
              <p className="truncate text-xs text-text-2">{r.request}</p>
            </div>
            <div className="shrink-0 text-right text-xs">
              <p className="font-medium text-text-strong">{r.owner}</p>
              <p className={cx(r.fresh ? 'text-blue-ink' : 'text-text-2')}>{r.due}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Step 4: the preferred time waits for a person; then "Approved by Sam". */
function SceneApprove() {
  return (
    <div className={cx(card, 'how-pop p-5')}>
      <p className="flex items-center gap-2 text-xs text-text-2">
        <span className="how-agent how-agent-booking_assist grid size-6 place-items-center rounded-pill">
          <AgentIcon code="booking_assist" className="size-3.5" />
        </span>
        Booking request
      </p>
      <p className="mt-3 text-lg font-semibold tracking-[-0.01em] text-text-strong">Cleaning · Dana Lee</p>
      <p className="mt-1 text-sm text-text-2">Preferred time: Thursday, 10:30 a.m.</p>
      <div className="relative mt-5 h-11">
        <div className="how-leave absolute inset-0 flex gap-2">
          <span className="how-press grid flex-1 place-items-center rounded-pill bg-dark-1 text-sm font-medium text-white">Approve</span>
          <span className="grid flex-1 place-items-center rounded-pill border-[0.5px] border-line-4 text-sm text-text-strong">Suggest a time</span>
        </div>
        <p className="how-arrive absolute inset-0 flex items-center gap-2 rounded-pill bg-blue-tint px-4 text-sm font-medium text-blue-ink">
          <Check /> Approved by Sam · Thursday 10:30 a.m.
        </p>
      </div>
      <p className="mt-4 text-xs text-text-2">Your team confirms each appointment based on availability.</p>
    </div>
  )
}

/** Step 5: in the calendar, plus drafts your team sends. */
function SceneSchedule() {
  const hours = ['9:00', '10:00', '11:00', '12:00']
  return (
    <div className="space-y-3">
      <div className={cx(card, 'how-pop p-4')}>
        <p className="flex items-center justify-between text-xs text-text-2">
          <span className="font-medium text-text-strong">Thursday</span>
          <span>Calendar</span>
        </p>
        <div className="relative mt-3">
          {hours.map((h) => (
            <p key={h} className="flex h-9 items-start gap-3 border-t border-line-1 pt-1 text-[0.6875rem] text-text-2">
              {h}
            </p>
          ))}
          <div className="how-pop how-d1 how-slot absolute top-[3.6rem] right-0 left-12 h-12 rounded-[10px] border-l-2 border-blue bg-blue-tint px-3 py-1.5">
            <p className="text-xs font-semibold text-blue-ink">10:30 · Dana Lee · Cleaning</p>
            <p className="text-[0.6875rem] text-blue-ink/80">Approved by Sam</p>
          </div>
        </div>
      </div>
      <div className={cx(card, 'how-pop how-d2 p-4')}>
        <p className="flex items-center gap-2 text-xs text-text-2">
          <span className="how-agent how-agent-reply_studio grid size-6 place-items-center rounded-pill">
            <AgentIcon code="reply_studio" className="size-3.5" />
          </span>
          Draft confirmation
          <span className="ml-auto rounded-pill bg-soft-2 px-2 py-0.5 text-[0.6875rem] text-text-strong">Your team sends it</span>
        </p>
        <p className="mt-2 text-sm text-text-strong">Hi Dana, you’re booked for Thursday at 10:30 a.m. See you then!</p>
      </div>
      <p className="how-pop how-d3 flex items-center gap-2 px-1 text-xs text-text-2">
        <span className="how-agent how-agent-review_reply_desk grid size-5 place-items-center rounded-pill">
          <AgentIcon code="review_reply_desk" className="size-3" />
        </span>
        After the visit, a reply to Dana’s review is drafted too.
      </p>
    </div>
  )
}

const SCENES = {
  in: SceneIn,
  answer: SceneAnswer,
  route: SceneRoute,
  approve: SceneApprove,
  schedule: SceneSchedule,
}

export function HowItWorks() {
  const steps = HOW.steps
  const last = steps.length - 1
  const section = useRef(null)
  const row = useRef(null)
  const { visible, still } = useLoop(section, 0, 60_000) // only: is it on screen, and may it move
  const [seen, setSeen] = useState(false)
  if (visible && !seen) setSeen(true)
  // Each time a card becomes the current one, its picture plays again.
  const [{ active, plays }, setView] = useState(() => ({ active: 0, plays: steps.map(() => 0) }))
  const [paused, setPaused] = useState(false)
  const [held, setHeld] = useState(false) // someone is swiping, dragging, pointing at or tabbing through the cards
  const letGo = useRef(0)
  const target = useRef(null) // where the row is being sent, so the cards it passes do not light up
  const drag = useRef(null)
  const headline = HOW.headline.split(' ')

  const arrive = (i) => setView((v) => (v.active === i ? v : { active: i, plays: v.plays.map((n, k) => (k === i ? n + 1 : n)) }))
  const hold = () => {
    clearTimeout(letGo.current)
    setHeld(true)
  }
  const release = (ms = HOLD_MS) => {
    clearTimeout(letGo.current)
    letGo.current = setTimeout(() => setHeld(false), ms)
  }
  useEffect(() => () => clearTimeout(letGo.current), [])

  const show = (i) => {
    const el = row.current
    const li = el?.children[i]
    if (!li) return
    target.current = i
    arrive(i)
    el.scrollTo?.({ left: li.offsetLeft - (el.clientWidth - li.offsetWidth) / 2, behavior: still ? 'auto' : 'smooth' })
  }

  // The browser does the swiping and snapping; the card crossing the middle of the row is the current one.
  useEffect(() => {
    const el = row.current
    if (!el || typeof IntersectionObserver !== 'function') return
    const middle = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue
          const i = [...el.children].indexOf(e.target)
          if (target.current !== null && target.current !== i) continue
          target.current = null
          arrive(i)
        }
      },
      { root: el, rootMargin: '0px -49% 0px -49%', threshold: 0 },
    )
    for (const li of el.children) middle.observe(li)
    return () => middle.disconnect()
  }, [])

  useEffect(() => {
    if (!visible || still || paused || held) return
    const id = setTimeout(() => show(active === last ? 0 : active + 1), NEXT_MS)
    return () => clearTimeout(id)
  })

  // A finger takes the row over from wherever it was being sent. A mouse can drag it too.
  const touch = { onTouchStart: () => { target.current = null; hold() }, onTouchEnd: () => release(), onTouchCancel: () => release(), onWheel: () => { target.current = null } }
  const mouse = {
    onPointerDown: (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return
      e.preventDefault() // no text selection while dragging
      drag.current = { x: e.clientX, left: row.current.scrollLeft, from: active }
      target.current = null
      row.current.setPointerCapture?.(e.pointerId)
      row.current.style.scrollSnapType = 'none'
    },
    onPointerMove: (e) => {
      if (drag.current) row.current.scrollLeft = drag.current.left - (e.clientX - drag.current.x)
    },
    onLostPointerCapture: (e) => {
      if (!drag.current) return
      const moved = e.clientX - drag.current.x
      const { from } = drag.current
      drag.current = null
      show(active !== from || Math.abs(moved) < 50 ? active : Math.min(last, Math.max(0, from - Math.sign(moved))))
      setTimeout(() => row.current && (row.current.style.scrollSnapType = ''), 600) // once it has arrived
    },
  }

  return (
    <section ref={section} id="how" data-nav-tone="sky" aria-labelledby="how-title" className="how-sky relative -mt-24 scroll-mt-16 text-white sm:-mt-32" style={{ '--how-p': active / last }}>
      {/* The section starts over the hero's bottom, see-through, and deepens to sky blue: no edge
          between them. A blurred wash of the hero's colours sits behind the join (decoration). */}
      <div aria-hidden="true" className="how-glow pointer-events-none absolute inset-x-0 top-0 h-72" />
      <div aria-hidden="true" className="h-34 sm:h-44" />

      <div
        className="relative overflow-hidden pt-20 pb-6 sm:pt-22"
        onFocus={(e) => e.target.matches?.(':focus-visible') && hold()}
        onBlur={() => release(0)}
      >
        <div className="mx-auto max-w-5xl px-6 text-center">
          <p className="how-tag inline-flex items-center gap-2 rounded-pill px-4 py-1.5 text-sm font-semibold">
            <span aria-hidden="true" className="size-1.5 rounded-pill bg-white" />
            {HOW.tag}
          </p>
          <h2 id="how-title" aria-label={HOW.headline} className="mt-4 text-[1.9rem] leading-[1.08] font-semibold tracking-[-0.035em] text-balance text-white sm:text-5xl lg:text-[3.5rem]">
            {headline.map((w, n) => (
              <span key={n} aria-hidden="true" className={cx('how-word', seen && 'how-word-on')} style={{ transitionDelay: `${n * 90}ms` }}>
                {w}{n < headline.length - 1 ? ' ' : ''}
              </span>
            ))}
          </h2>
          <p className={cx('how-sub how-word mx-auto mt-3 max-w-2xl text-[0.9375rem] leading-snug text-balance text-white/80 sm:mt-4 sm:text-lg', seen && 'how-word-on')} style={{ transitionDelay: `${headline.length * 90}ms` }}>{HOW.sub}</p>
        </div>

        {/* The line fills with the steps; each number goes to its card. */}
        <div className="mx-auto mt-5 w-full max-w-xl px-8 sm:mt-6">
          <div className="relative flex items-center justify-between">
            <span aria-hidden="true" className="absolute inset-x-3 top-1/2 h-0.5 -translate-y-1/2 overflow-hidden rounded-pill bg-white/20">
              <span className="how-line block h-full w-full rounded-pill bg-white" />
            </span>
            {steps.map((s, i) => (
              <button
                key={s.key}
                type="button"
                onClick={() => { hold(); show(i); release() }}
                aria-current={i === active ? 'step' : undefined}
                aria-label={`Step ${i + 1}: ${s.title}`}
                className={cx(
                  'relative grid size-8 place-items-center rounded-pill text-[13px] font-semibold transition-[background-color,color,box-shadow] duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white',
                  i <= active ? 'bg-white text-blue-ink' : 'how-node-off text-white/85',
                  i === active && 'how-node-on',
                )}
              >
                {i < active ? <Check /> : i + 1}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-2 w-full" onPointerEnter={(e) => e.pointerType === 'mouse' && hold()} onPointerLeave={(e) => e.pointerType === 'mouse' && release(0)}>
          <ol ref={row} tabIndex={0} aria-label="The five steps" {...touch} {...mouse} className="how-row relative flex snap-x snap-mandatory gap-4 overflow-x-auto overscroll-x-contain py-4 [scrollbar-width:none] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white sm:gap-6">
            {steps.map((s, i) => {
              const Scene = SCENES[s.key]
              return (
                <li
                  key={s.key}
                  className={cx(
                    'how-card how-tile relative flex shrink-0 snap-center snap-always flex-col overflow-hidden rounded-[30px]',
                    'h-[clamp(24rem,calc(100svh-370px),34rem)] w-[78vw] max-w-[22rem]',
                    'sm:h-[clamp(20rem,calc(100svh-365px),36rem)] sm:w-[clamp(17rem,calc((100svh-365px)*0.78),27rem)] sm:max-w-none',
                    // Short laptop screens: the line under the headline hides, so the cards get its room.
                    '[@media(min-width:640px)_and_(max-height:680px)]:h-[calc(100svh-300px)] [@media(min-width:640px)_and_(max-height:680px)]:w-[20rem]',
                    i === active && 'how-card-on',
                  )}
                >
                  {/* Portrait card: the picture takes the top two-thirds, then a short fade into dark navy
                      glass that holds the title, one or two lines of text and the agents' icons. */}
                  <div aria-hidden="true" className="how-pic relative flex basis-[66%] flex-none items-center justify-center overflow-hidden">
                    <div key={plays[i]} className={cx('how-fit w-[24rem] shrink-0', s.key === 'schedule' && 'how-fit-tall')}>
                      <Scene />
                    </div>
                  </div>
                  <div className="how-tile-text relative flex min-h-0 flex-1 flex-col justify-end px-5 pb-5 sm:px-6 sm:pb-5">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="text-lg leading-tight font-semibold tracking-[-0.01em] text-white sm:text-xl">{s.title}</h3>
                      <ul className="how-chips flex shrink-0 gap-1 pt-0.5" aria-label="Agents in this step">
                        {s.agents.map((code) => (
                          <li key={code} title={planByCode(code)?.name} className={cx('how-agent grid size-6 place-items-center rounded-pill ring-1 ring-white/25', `how-agent-${code}`)}>
                            <AgentIcon code={code} className="size-3" />
                            <span className="sr-only">{planByCode(code)?.name}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <p className="mt-1.5 line-clamp-2 text-sm leading-snug text-white/75 sm:text-[0.9375rem]">{s.short}</p>
                  </div>
                </li>
              )
            })}
          </ol>
        </div>
        {!still && (
          <div className="mt-2 text-center">
            <button type="button" onClick={() => setPaused((p) => !p)} aria-label={paused ? 'Play the walkthrough' : 'Pause the walkthrough'} className="inline-grid size-11 place-items-center rounded-pill bg-white/15 text-white hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
              <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden="true"><path d={paused ? 'M8 5v14l11-7z' : 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z'} /></svg>
            </button>
          </div>
        )}
      </div>
      {/* Navy fades into the next section's light grey: no edge, no rounded corner. */}
      <div aria-hidden="true" className="how-end h-28 sm:h-40" />
    </section>
  )
}
