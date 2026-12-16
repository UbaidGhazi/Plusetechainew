import { useEffect, useRef, useState } from 'react'
import { clamp01 } from './useScrollVars.js'
import { planByCode } from '@pulse/shared'
import { cx } from '../../lib/cx.js'
import { HOW } from './content.js'
import { Reveal } from './Reveal.jsx'

// "How it works" (website review, 16 Dec 2026): one sample request moving through the agents, as
// five cards in a row. The section pins (heading, line and cards on one screen) and scrolling down
// slides the cards sideways: the current step's card sits in the centre, its neighbours peek at the
// edges, and the line on top fills as you go. Phones work the same way, with larger pictures and
// each card's number (website review, 16 Dec 2026). Nothing moves by itself. The
// background runs from white through sky blue into deep navy. Each card's picture is an
// illustration with sample data, hidden from screen readers: the titles and texts carry the meaning.

const SLIDE = 1.5 // px scrolled down per px the cards move sideways

const ICONS = {
  ai_receptionist: <path d="M6.5 4h3l1.5 4-2 1.2a10 10 0 0 0 5.8 5.8L16 13l4 1.5v3A2.5 2.5 0 0 1 17.5 20 14 14 0 0 1 4 6.5 2.5 2.5 0 0 1 6.5 4z" />,
  website_lead_desk: <path d="M4 5h16v11H9l-5 4V5z" />,
  whatsapp_lead_desk_care: (
    <>
      <path d="M4 20l1.3-3.8A8 8 0 1 1 8 19z" />
      <path d="M9 10.5c.5 2 2 3.5 4.5 4.5" />
    </>
  ),
  phone_web_lead_desk: (
    <>
      <path d="M4 13l2.5-7h11L20 13v5H4z" />
      <path d="M4 13h5l1 2h4l1-2h5" />
    </>
  ),
  booking_assist: (
    <>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M4 10h16M9 3v4M15 3v4" />
    </>
  ),
  reply_studio: <path d="M5 19l1-4L15.5 5.5a2 2 0 0 1 3 3L9 18z" />,
  review_reply_desk: <path d="M12 4l2.4 5 5.3.6-4 3.6 1.1 5.3L12 15.8 7.2 18.5l1.1-5.3-4-3.6 5.3-.6z" />,
}

function AgentIcon({ code, className = 'size-4' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[code]}
    </svg>
  )
}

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
  const pin = useRef(null)
  const viewport = useRef(null)
  const row = useRef(null)
  const [active, setActive] = useState(0)
  // Each time a card becomes the current one, its picture plays again.
  const [plays, setPlays] = useState(() => steps.map(() => 0))

  const [words, setWords] = useState(0)
  const headline = HOW.headline.split(' ')

  // Where the row sits for each step: the first card against the left edge, the last against the
  // right edge, and every card between them in the centre. Also how far the page scrolls while pinned.
  const measure = () => {
    const cards = row.current ? [...row.current.children] : []
    const vw = viewport.current?.clientWidth ?? 0
    const pad = vw < 640 ? 16 : 32
    const spots = cards.map((c, i) => {
      if (i === 0) return pad - c.offsetLeft
      if (i === cards.length - 1) return vw - pad - (c.offsetLeft + c.offsetWidth)
      return vw / 2 - (c.offsetLeft + c.offsetWidth / 2)
    })
    const travel = spots.length > 1 ? Math.max(0, spots[0] - spots[spots.length - 1]) * SLIDE : 0
    return { spots, travel }
  }

  useEffect(() => {
    let frame = 0
    let shown = -1
    const update = () => {
      frame = 0
      const el = pin.current
      if (!el || !viewport.current) return
      const vh = window.innerHeight
      const { spots, travel } = measure()
      el.style.height = `${Math.round(vh + travel)}px`
      const top = el.getBoundingClientRect().top
      // The headline writes itself in, word by word, as the panel comes up the screen; it is
      // complete before the panel pins and the cards start to move.
      const k = Math.round(clamp01((vh * 0.92 - top) / (vh * 0.55)) * headline.length)
      setWords((w) => (w === k ? w : k))
      const p = travel ? clamp01(-top / travel) : 0
      // Slide between the row's spots for the two steps either side of the scroll position.
      const f = p * last
      const i = Math.min(Math.floor(f), last)
      const x = spots.length ? spots[i] + ((spots[Math.min(i + 1, last)] ?? spots[i]) - spots[i]) * (f - i) : 0
      el.style.setProperty('--how-p', p.toFixed(4))
      el.style.setProperty('--how-x', `${x.toFixed(1)}px`)
      const step = Math.round(f)
      if (step !== shown) {
        shown = step
        setActive(step)
        setPlays((v) => v.map((n, k) => (k === step ? n + 1 : n)))
      }
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [last, headline.length])

  // A number on the line scrolls the page to that step's card.
  const goTo = (i) => {
    setActive(i)
    const el = pin.current
    const { travel } = measure()
    if (!el || !travel || typeof window.scrollTo !== 'function') return
    try {
      window.scrollTo({
        top: el.getBoundingClientRect().top + window.scrollY + (i / last) * travel,
        behavior: 'smooth',
      })
    } catch {
      /* not available (tests) */
    }
  }

  return (
    <section id="how" data-nav-tone="sky" aria-labelledby="how-title" className="how-sky relative scroll-mt-16 rounded-[28px_28px_40px_40px] text-white">
      {/* A short white-to-sky-blue fade, so the heading sits close to the hero. */}
      <div aria-hidden="true" className="h-10 sm:h-12" />

      <div ref={pin} className="relative">
        <div className="sticky top-0 flex h-dvh flex-col justify-start overflow-hidden pt-20 pb-6 sm:pt-22">
          <div className="mx-auto max-w-5xl px-6 text-center">
            <p className="how-tag inline-flex items-center gap-2 rounded-pill px-4 py-1.5 text-sm font-semibold">
              <span aria-hidden="true" className="size-1.5 rounded-pill bg-white" />
              {HOW.tag}
            </p>
            <h2 id="how-title" aria-label={HOW.headline} className="mt-4 text-[1.9rem] leading-[1.08] font-semibold tracking-[-0.035em] text-balance text-white sm:text-5xl lg:text-[3.5rem]">
              {headline.map((w, n) => (
                <span key={n} aria-hidden="true" className={cx('how-word', n < words && 'how-word-on')}>
                  {w}{n < headline.length - 1 ? ' ' : ''}
                </span>
              ))}
            </h2>
            <p className={cx('how-sub how-word mx-auto mt-3 max-w-2xl text-[0.9375rem] leading-snug text-balance text-white/80 sm:mt-4 sm:text-lg', words >= headline.length && 'how-word-on')}>{HOW.sub}</p>
          </div>

          {/* The line: it fills as you scroll; each number jumps to its card. */}
          <div className="mx-auto mt-5 w-full max-w-xl px-8 sm:mt-6">
            <div className="relative flex items-center justify-between">
              <span aria-hidden="true" className="absolute inset-x-3 top-1/2 h-0.5 -translate-y-1/2 overflow-hidden rounded-pill bg-white/20">
                <span className="how-line block h-full rounded-pill bg-white" />
              </span>
              {steps.map((s, i) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => goTo(i)}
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

          <div ref={viewport} className="mt-6 w-full sm:mt-6">
            <ol ref={row} className="how-row relative flex w-max gap-4 sm:gap-6">
              {steps.map((s, i) => {
                const Scene = SCENES[s.key]
                return (
                  <li
                    key={s.key}
                    className={cx(
                      'how-card how-tile relative flex shrink-0 flex-col overflow-hidden rounded-[30px]',
                      'h-[clamp(24rem,calc(100dvh-370px),34rem)] w-[78vw] max-w-[22rem]',
                      'sm:h-[clamp(20rem,calc(100dvh-365px),36rem)] sm:w-[clamp(17rem,calc((100dvh-365px)*0.78),27rem)] sm:max-w-none',
                      // Short laptop screens: the line under the headline hides, so the cards get its room.
                      '[@media(min-width:640px)_and_(max-height:680px)]:h-[calc(100dvh-300px)] [@media(min-width:640px)_and_(max-height:680px)]:w-[20rem]',
                      i === active && 'how-card-on',
                    )}
                  >
                    {/* Portrait card: the picture takes the top two-thirds, then a short fade into dark navy
                        glass that holds the title, one or two lines of text and the agents' icons. */}
                    <div aria-hidden="true" className="how-pic relative flex basis-[66%] flex-none items-center justify-center overflow-hidden">
                      <span className="absolute bottom-6 left-3 z-10 rounded-pill bg-page/85 px-2 py-0.5 text-[0.625rem] text-text-2">Sample</span>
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
        </div>
      </div>
      <div aria-hidden="true" className="h-16 sm:h-24" />
    </section>
  )
}
