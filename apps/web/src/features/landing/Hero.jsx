import { useEffect, useRef } from 'react'
import mark from '../../assets/deskavo-mark.png'
import { buttonClasses } from '../../components/ui/buttonStyles.js'
import { cx } from '../../lib/cx.js'
import { HERO } from './content.js'
import { Reveal } from './Reveal.jsx'
import { AgentCards, MacWindow } from './AgentCards.jsx'
import { useLoop } from './useLoop.js'
import { ScaleToFit } from './ScaleToFit.jsx'
import { SampleNote } from './SampleLabel.jsx'

const clamp = (n) => Math.min(1, Math.max(0, n))

// Scroll story for the hero, written to CSS variables so nothing re-renders while scrolling:
//   --q  0 → 1 while the hero scrolls up to its foot: the copy lifts and fades, the window grows.
//   --p  0 → 1 once the hero is pinned (sticky) and the next section slides up over it: the
//        whole hero fades and rolls back.
// Every step follows the visitor's own scrolling; nothing plays on its own.
function useHeroScroll() {
  const ref = useRef(null)

  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      const el = ref.current
      if (!el) return
      const vh = window.innerHeight
      const pinAt = Math.max(1, el.offsetHeight - vh) // scrollY at which the hero's foot meets the viewport's
      el.style.top = `${Math.min(0, vh - el.offsetHeight)}px` // pin by the foot, so all of it is seen first
      el.style.setProperty('--q', clamp(window.scrollY / pinAt).toFixed(3))
      el.style.setProperty('--p', clamp((window.scrollY - pinAt) / (vh * 0.9)).toFixed(3))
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
  }, [])

  return ref
}

export function Hero() {
  const ref = useHeroScroll()

  return (
    <section ref={ref} aria-labelledby="hero-title" className="hero sticky z-0 overflow-hidden bg-page">
      <div className="hero-stage relative">
        {/* Soft violet wash behind the lower half, like the light under the window. */}
        <div aria-hidden="true" className="hero-tint pointer-events-none absolute inset-x-0 bottom-0 h-3/4 bg-linear-to-b from-transparent via-purple/5 to-purple/15" />
        <PixelPillar />

        <div className="hero-copy relative mx-auto flex max-w-5xl flex-col items-center justify-center px-4 pt-12 pb-14 text-center lg:min-h-[calc(100svh-10rem)] lg:pt-8 lg:pb-28">
          <Reveal index={0}>
            <a href="#how" className="glow-pill a-colors inline-flex min-h-9 items-center gap-1.5 rounded-pill bg-page px-4 text-sm font-medium text-text-strong hover:bg-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue">
              {HERO.eyebrow}
              <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 text-text-2">
                <path d="M6 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </a>
          </Reveal>
          <Reveal
            as="h1"
            index={1}
            id="hero-title"
            className="mt-8 max-w-4xl text-[2.25rem] leading-[1.05] font-semibold tracking-[-0.04em] text-balance sm:text-6xl"
          >
            {HERO.headline}
          </Reveal>
          <Reveal as="p" index={2} className="mt-5 max-w-2xl text-base leading-[1.55] text-pretty text-text-2 sm:mt-6 sm:text-lg md:text-xl">
            {HERO.offer}
          </Reveal>
          <Reveal index={3} className="mt-8 flex flex-wrap justify-center gap-3">
            <a href="#demo" className={buttonClasses()}>{HERO.primary}</a>
            <a href="/pricing" className={buttonClasses({ variant: 'secondary' })}>{HERO.secondary}</a>
          </Reveal>
          <Reveal index={4} className="mt-5">
            <a
              href={HERO.sampleCallHref}
              className="a-colors group inline-flex min-h-11 items-center gap-2.5 rounded-pill px-3 text-sm font-medium text-text-strong hover:text-text-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
            >
              <span aria-hidden="true" className="grid size-8 place-items-center rounded-pill bg-navy text-white transition-transform duration-200 group-hover:scale-105">
                <svg viewBox="0 0 16 16" className="ml-0.5 size-3" fill="currentColor">
                  <path d="M4 2.5v11l9-5.5z" />
                </svg>
              </span>
              {HERO.sampleCall}
            </a>
          </Reveal>
        </div>

        {/* From 1024 px: the dashboard in the middle with three small assistant windows round it.
            Below 1024 px: the same dashboard, complete, scaled to fit and playing a live loop. */}
        <div className="relative px-4 pb-16 md:pb-24">
          <div className="hero-window relative mx-auto max-w-[80rem] lg:pb-14">
            <Reveal index={4} className="relative z-10 mx-auto hidden lg:block lg:w-[64%]">
              <AppWindow />
            </Reveal>
            <Reveal index={4} className="relative z-10 lg:hidden">
              <MobileWindow />
              <p className="mt-3 text-center">
                <SampleNote as="span" className="inline-block rounded-pill bg-page/85 px-3 py-1" />
              </p>
            </Reveal>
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

/** Purple light across the whole foot of the hero, ruled with 0.5px vertical lines. */
function PixelPillar() {
  return (
    <div aria-hidden="true" className="hero-tint pointer-events-none absolute inset-x-0 bottom-0 h-[70%]">
      <div className="absolute inset-x-[-10%] bottom-[-20%] h-3/4 rounded-[50%] bg-purple/35 blur-3xl" />
      <div className="pillar-lines absolute inset-0" />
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
