import { useEffect, useId, useRef } from 'react'
import mark from '../../assets/deskavo-mark.png'
import { cx } from '../../lib/cx.js'
import { HERO } from './content.js'
import { Reveal } from './Reveal.jsx'
import { AgentCards, MacWindow } from './AgentCards.jsx'
import { useLoop } from './useLoop.js'
import { ScaleToFit } from './ScaleToFit.jsx'
import { SampleNote } from './SampleLabel.jsx'

const clamp = (n) => Math.min(1, Math.max(0, n))

// Scroll story for the hero, written to CSS variables so nothing re-renders while scrolling. Movement
// only, never a fade or blur (website review, 15 Dec 2026):
//   --q  0 → 1 while the hero scrolls up to its foot: the copy lifts, the dashboard rises and grows,
//   --w  0 → 1 the mascot's walk along the dashboard's top, from the right corner to the left.
//   --p  0 → 1 once the hero is pinned and the next section slides up over it: the hero eases back.
function useHeroScroll() {
  const ref = useRef(null)

  useEffect(() => {
    let frame = 0
    let still = 0
    const update = () => {
      frame = 0
      const el = ref.current
      if (!el) return
      const vh = window.innerHeight
      const pinAt = Math.max(1, el.offsetHeight - vh)
      el.style.top = `${Math.min(0, vh - el.offsetHeight)}px` // pin by the foot, so all of it is seen first
      el.style.setProperty('--q', clamp(window.scrollY / pinAt).toFixed(3))
      // The mascot's walk gets at least ¾ of a screen of scrolling, so on a short phone hero it
      // doesn't dash across in one flick.
      el.style.setProperty('--w', clamp(window.scrollY / Math.max(pinAt, vh * 0.75)).toFixed(3))
      el.style.setProperty('--p', clamp((window.scrollY - pinAt) / (vh * 0.9)).toFixed(3))
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
      // The mascot only takes steps while the page is scrolling.
      ref.current?.classList.add('hero-scrolling')
      clearTimeout(still)
      still = setTimeout(() => ref.current?.classList.remove('hero-scrolling'), 220)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(still)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [])

  return ref
}

export function Hero() {
  const ref = useHeroScroll()

  return (
    <section ref={ref} data-nav-tone="sky" aria-labelledby="hero-title" className="hero hero-sky sticky z-0 -mt-17 overflow-hidden pt-17">
      <div className="hero-stage relative">
        <SkyDecor />

        <div className="hero-copy relative mx-auto flex max-w-5xl flex-col items-center justify-center px-4 pt-10 pb-10 text-center lg:pt-12 lg:pb-12">
          <Reveal index={0}>
            <a href="#how" className="hero-badge a-colors inline-flex min-h-11 items-center gap-2 rounded-pill py-1.5 pr-4 pl-1.5 text-[13px] font-medium sm:gap-2.5 sm:pr-5 text-text-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue sm:text-[15px]">
              <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-pill bg-page shadow-[0_2px_6px_rgb(20_19_66/0.15)]">
                <img src={mark} alt="" className="h-4 w-auto" />
              </span>
              {HERO.eyebrow}
            </a>
          </Reveal>
          <Reveal
            as="h1"
            index={1}
            id="hero-title"
            className="mt-6 max-w-4xl text-[2.75rem] leading-[1.02] font-semibold tracking-[-0.045em] text-balance text-dark-1 sm:mt-7 sm:text-6xl lg:text-[4.5rem]"
          >
            {HERO.headline}
          </Reveal>
          <Reveal as="p" index={2} className="mt-5 max-w-xl text-[17px] leading-[1.55] text-pretty text-text/80 sm:mt-6 sm:text-xl">
            {HERO.offer}
          </Reveal>
          <Reveal index={3} className="mt-8 flex flex-wrap justify-center gap-3 sm:gap-4">
            <a href="#demo" className="hero-primary a-colors inline-flex min-h-13 items-center gap-2.5 rounded-pill px-7 text-base font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-navy sm:min-h-14 sm:px-8 sm:text-lg">
              {HERO.primary}
              <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" />
              </svg>
            </a>
            <a href="/pricing" className="hero-secondary a-colors inline-flex min-h-13 items-center rounded-pill px-7 text-base font-medium text-dark-1 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-navy sm:min-h-14 sm:px-8 sm:text-lg">
              {HERO.secondary}
            </a>
          </Reveal>
        </div>

        {/* From 1024 px: the dashboard in the middle with three small assistant windows round it.
            Below 1024 px: the same dashboard, complete, scaled to fit and playing a live loop. */}
        <div className="relative px-4 pb-16 md:pb-24">
          <div className="hero-window relative mx-auto max-w-[80rem] lg:pb-14">
            <div className="relative z-10 mx-auto hidden lg:block lg:w-[64%]">
              {/* The mascot walks along the top edge of the dashboard as the page scrolls. */}
              <div aria-hidden="true" className="pointer-events-none absolute inset-x-10 -top-[84px] z-20 h-24">
                <Mascot className="mascot-walker absolute top-0 size-24" />
              </div>
              <AppWindow />
            </div>
            <div className="relative z-10 lg:hidden">
              <div aria-hidden="true" className="pointer-events-none absolute inset-x-4 -top-[60px] z-20 h-[68px]">
                <Mascot className="mascot-walker absolute top-0 size-[68px] [--m:68px]" />
              </div>
              <MobileWindow />
              <p className="mt-3 text-center">
                <SampleNote as="span" className="inline-block rounded-pill bg-page/85 px-3 py-1" />
              </p>
            </div>
            <AgentCards />
          </div>
          <p className="relative z-10 mt-4 hidden text-center lg:block">
            <SampleNote as="span" className="inline-block rounded-pill bg-page/85 px-3 py-1" />
          </p>
        </div>
      </div>
    </section>
  )
}

/** One cloud drawn as three white outlines, offset like a stack. */
function Cloud({ className }) {
  const d = 'M26 62h70a19 19 0 0 0 3-38 27 27 0 0 0-51-8 18 18 0 0 0-24 13 16 16 0 0 0 2 33z'
  return (
    <svg aria-hidden="true" viewBox="0 0 124 70" className={cx('hero-cloud absolute', className)} fill="none" stroke="currentColor" strokeWidth="1.2">
      <path d={d} />
      <path d={d} transform="translate(9 3) scale(0.9)" opacity="0.8" />
      <path d={d} transform="translate(17 6) scale(0.8)" opacity="0.6" />
    </svg>
  )
}

/** The sky behind the hero: outlined clouds that drift and dotted lines that curve across it. */
function SkyDecor() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 text-white">
      {/* Warm light low on both sides, behind the dashboard, as in the reference. */}
      <div className="hero-warm absolute inset-x-0 bottom-0 h-[60%]" />
      <svg className="hero-dots absolute inset-x-0 top-0 h-[700px] w-full" viewBox="0 0 1440 700" preserveAspectRatio="none" fill="none">
        <path d="M-20 100C260 130 520 140 760 110S1180 40 1460 90" />
        <path d="M-20 230C220 210 420 270 700 250S1140 170 1460 220" />
        <path d="M-20 430C300 460 560 450 820 400S1200 350 1460 380" />
      </svg>
      {/* Placed as in the reference, but measured from the page centre so they always sit beside
          the copy (about 1,000 px wide), never behind it. On phones only two small ones, above and
          below the text. */}
      <Cloud className="-top-3 left-[calc(50%-260px)] w-[130px] max-sm:hidden" />
      <Cloud className="top-[110px] left-[calc(50%+520px)] w-[240px] [animation-delay:-9s] max-sm:-top-5 max-sm:right-2 max-sm:left-auto max-sm:w-[80px] max-sm:opacity-70" />
      <Cloud className="top-[260px] right-[calc(50%+540px)] w-[300px] [animation-delay:-4s] max-sm:hidden" />
      <Cloud className="top-[560px] left-[calc(50%+600px)] w-[130px] opacity-70 [animation-delay:-14s] max-sm:hidden" />
    </div>
  )
}

/**
 * Deskavo's little helper on the corner of the dashboard: a soft blue-to-violet cloud with happy
 * closed eyes, that walks along the window's top edge as the page scrolls. Decorative only.
 */
function Mascot({ className }) {
  // Own gradient id per copy: the desktop copy is display:none on phones, and a gradient inside a
  // hidden element would leave the phone copy without its colour.
  const body = `mascot-body-${useId().replace(/:/g, '')}`
  return (
    <div aria-hidden="true" className={cx('pointer-events-none', className)}>
      <svg viewBox="0 0 120 120" className="mascot relative size-full">
        <defs>
          <radialGradient id={body} gradientUnits="userSpaceOnUse" cx="48" cy="34" r="88">
            <stop offset="0%" className="mascot-s1" />
            <stop offset="35%" className="mascot-s2" />
            <stop offset="70%" className="mascot-s3" />
            <stop offset="100%" className="mascot-s4" />
          </radialGradient>
        </defs>
        <g fill={`url(#${body})`}>
          <circle cx="60" cy="62" r="30" />
          <circle cx="40" cy="46" r="16" />
          <circle cx="60" cy="38" r="17" />
          <circle cx="80" cy="46" r="16" />
          <circle cx="34" cy="68" r="15" />
          <circle cx="86" cy="68" r="15" />
          <circle cx="46" cy="86" r="14" />
          <circle cx="74" cy="86" r="14" />
          <ellipse cx="24" cy="76" rx="8" ry="6" />
          <ellipse cx="96" cy="76" rx="8" ry="6" />
          <ellipse className="mascot-foot" cx="48" cy="104" rx="8" ry="7" />
          <ellipse className="mascot-foot mascot-foot-r" cx="72" cy="104" rx="8" ry="7" />
        </g>
        <ellipse cx="46" cy="40" rx="10" ry="6" className="mascot-shine" />
        <g className="mascot-face" strokeWidth="3.4" strokeLinecap="round" fill="none">
          <path d="M42 63q6-7 12 0" />
          <path d="M66 63q6-7 12 0" />
          <path d="M54 74q6 5 12 0" strokeWidth="2.6" />
        </g>
        <ellipse cx="40" cy="72" rx="6" ry="3.5" className="mascot-blush" />
        <ellipse cx="80" cy="72" rx="6" ry="3.5" className="mascot-blush" />
      </svg>
    </div>
  )
}

const TONE = {
  New: 'bg-blue-tint text-blue-ink',
  Assigned: 'bg-assigned-bg text-assigned-ink',
  'Due today': 'bg-due-bg text-due-ink',
  Overdue: 'bg-danger-bg text-danger',
  Booked: 'bg-mint text-booked-ink',
}

const ROWS = [
  ['Maya Chen', 'Website', 'Saturday availability', 'New', 'Front desk', 'Today 2:00 pm'],
  ['Omar Haddad', 'Phone', 'Callback after 5 pm', 'Assigned', 'Sam', 'Today 5:30 pm'],
  ['Priya Nair', 'WhatsApp', 'Quote for two rooms', 'Due today', 'Front desk', 'Today 6:00 pm'],
  ['Lucas Martin', 'Website', 'Thursday 10:30 visit', 'Booked', 'Alex', 'Done'],
  ['Dana Lee', 'Phone', 'Cleaning next week', 'New', 'Front desk', 'Tomorrow'],
  ['Noah Patel', 'WhatsApp', 'Opening hours', 'Overdue', 'Sam', 'Yesterday'],
  ['Ella Moreau', 'Website', 'Price list request', 'Assigned', 'Alex', 'Tomorrow'],
  ['Ravi Shah', 'Phone', 'Change of address', 'Booked', 'Owner', 'Done'],
]

const CHANNEL_DOT = { Website: 'bg-blue', Phone: 'bg-purple', WhatsApp: 'bg-booked-ink' }

function Icon({ d }) {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5 shrink-0 text-text-2">
      <path d={d} stroke="currentColor" strokeWidth="1.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

const NAV = [
  ['Home', 'M3 7.5 8 3l5 4.5V13H3z'],
  ['Inbox', 'M2.5 9h3l1 2h3l1-2h3M2.5 9 4 3.5h8L13.5 9v4h-11z'],
  ['Overdue', 'M8 4.5V8l2.5 1.5M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12z'],
  ['Activity', 'M2 8h3l2-4 2 8 2-4h3'],
  ['Usage', 'M3 13V9m4 4V5m4 8V7'],
]

const NEW_LEAD = ['Grace Kim', 'Website', 'Pricing question', 'New', 'Assistant', 'Just now']

/**
 * The live loop for the mobile copy: a new website lead arrives at the top, Maya Chen moves from
 * New to Assigned to Booked, and a soft highlight walks down the rows.
 */
function liveRows(step) {
  const maya = [...ROWS[0]]
  if (step >= 2) maya[3] = 'Assigned'
  if (step >= 4) [maya[3], maya[5]] = ['Booked', 'Sat 10:00 am']
  const rows = [maya, ...ROWS.slice(1)]
  return step >= 1 ? [NEW_LEAD, ...rows.slice(0, -1)] : rows
}

/**
 * The centre dashboard: the Pulse leads table inside a macOS window. `full` shows every column and
 * the sidebar whatever the screen size (the mobile copy is drawn at desktop width and scaled down);
 * `step` (mobile only) plays the live loop.
 */
function AppWindow({ full = false, step = null }) {
  const live = step !== null
  const rows = live ? liveRows(step) : ROWS
  const show = (cls, display = 'table-cell') => (full ? display : `hidden ${cls}`)
  return (
    <div role="img" aria-label="Preview of the Deskavo lead dashboard: today's website, phone and WhatsApp leads with their status, owner and due time">
      <MacWindow large className={full ? 'border-purple/30!' : undefined}>
        <div aria-hidden="true" className="flex text-left text-[13px]">
          <div className={cx('w-44 shrink-0 border-r-[0.5px] border-line-3 p-2.5', show('md:block', 'block'))}>
            <div className="mb-3 flex items-center gap-2 px-1.5 font-semibold text-text-strong">
              <img src={mark} alt="" className="h-4 w-auto" />
              Deskavo
              <Icon d="M5 6.5 8 9.5l3-3" />
            </div>
            <div className="mb-3 flex items-center justify-between rounded-control border-[0.5px] border-line-3 px-2 py-1 text-text-2">
              Quick actions <span className="font-mono text-[11px] text-text-2">⌘K</span>
            </div>
            {NAV.map(([label, d], i) => (
              <div key={label} className={cx('mb-0.5 flex items-center gap-2 rounded-control px-2 py-1', i === 1 ? 'bg-soft-2 font-medium text-text-strong' : 'text-text')}>
                <Icon d={d} /> {label}
              </div>
            ))}
            <div className="mt-4 mb-1 px-2 text-[12px] text-text-2">Records</div>
            {['Leads', 'Businesses'].map((label, i) => (
              <div key={label} className="flex items-center gap-2 rounded-control px-2 py-1 text-text">
                <span className={cx('size-3 rounded-[3px]', i === 0 ? 'bg-blue' : 'bg-purple')} /> {label}
              </div>
            ))}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between border-b-[0.5px] border-line-3 px-3 py-2">
              <span className="truncate text-text-2">
                Inbox <span className="text-muted-2">›</span> <span className="font-medium text-text-strong">All leads</span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="flex -space-x-1.5">
                  {['bg-blue', 'bg-due-ink', 'bg-purple'].map((c) => (
                    <span key={c} className={cx('size-5 rounded-pill border-2 border-page', c)} />
                  ))}
                </span>
                <span className={cx('rounded-control border-[0.5px] border-line-3 px-2 py-0.5 text-text', show('sm:inline', 'inline'))}>Share</span>
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 border-b-[0.5px] border-line-3 px-3 py-1.5 text-text">
              <span className="flex min-w-0 items-center gap-2">
                <span className="rounded-control bg-mint px-2 py-0.5 font-medium text-booked-ink">Open leads ▾</span>
                <span className={cx('truncate rounded-control border-[0.5px] border-line-3 px-2 py-0.5', show('sm:inline', 'inline'))}>Sorted by due time</span>
                <span className={cx('rounded-control border-[0.5px] border-line-3 px-2 py-0.5', show('lg:inline', 'inline'))}>Filter · 2</span>
              </span>
              <span className={cx('shrink-0 text-text-2', show('sm:inline', 'inline'))}>Export ▾</span>
            </div>

            <table className="w-full table-fixed border-collapse">
              <thead>
                <tr className="text-left text-[12px] text-text-2">
                  <th className="w-[26%] px-3 py-1.5 font-medium">Lead</th>
                  <th className={cx('w-[16%] px-2 py-1.5 font-medium', show('sm:table-cell'))}>Channel</th>
                  <th className={cx('px-2 py-1.5 font-medium', show('md:table-cell'))}>Request</th>
                  <th className="w-[16%] px-2 py-1.5 font-medium">Status</th>
                  <th className={cx('w-[13%] px-2 py-1.5 font-medium', show('xl:table-cell'))}>Owner</th>
                  <th className="w-[16%] px-2 py-1.5 font-medium">Due</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(([name, channel, request, status, owner, due], i) => (
                  <tr
                    key={name}
                    className={cx(
                      'border-t-[0.5px] border-line-3 transition-colors duration-500',
                      live && name === NEW_LEAD[0] && 'agent-in',
                      live && i === step + 1 && 'bg-blue-tint/50',
                    )}
                  >
                    <td className="truncate px-3 py-[7px] font-medium text-text-strong">{name}</td>
                    <td className={cx('truncate px-2', show('sm:table-cell'))}>
                      <span className="inline-flex items-center gap-1.5 text-text">
                        <span className={cx('size-1.5 rounded-pill', CHANNEL_DOT[channel])} /> {channel}
                      </span>
                    </td>
                    <td className={cx('truncate px-2 text-text-2', show('md:table-cell'))}>{request}</td>
                    <td className="px-2">
                      <span key={status} className={cx('rounded-[5px] px-1.5 py-0.5 text-[12px] font-medium whitespace-nowrap', TONE[status], live && 'agent-in inline-block')}>{status}</span>
                    </td>
                    <td className={cx('truncate px-2 text-text', show('xl:table-cell'))}>{owner}</td>
                    <td className="truncate px-2 text-text-2">{due}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </MacWindow>
    </div>
  )
}

/**
 * Phones and tablets: the same lead dashboard as on desktop, complete (sidebar and every column),
 * scaled down to fit the screen when it is narrower than 660 px. It plays a live loop: a new lead
 * arrives, a status moves on and a highlight walks down the rows.
 */
function MobileWindow() {
  const ref = useRef(null)
  const { step } = useLoop(ref, 5, 1800)
  return (
    <div ref={ref} className="mx-auto max-w-3xl">
      <ScaleToFit width={660}>
        <div className="rounded-[16px] shadow-[0_30px_60px_-30px_rgb(124_77_230/0.5)]">
          <AppWindow full step={step} />
        </div>
      </ScaleToFit>
    </div>
  )
}
