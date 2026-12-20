import { useEffect, useRef } from 'react'
import mark from '../../assets/deskavo-mark.svg'
import { BrandIcon, UiIcon } from '../../components/BrandIcon.jsx'
import { Avatar, AvatarStack } from './Avatar.jsx'
import LayoutGrid from '~icons/lucide/layout-grid'
import Building2 from '~icons/lucide/building-2'
import Users from '~icons/lucide/users'
import Activity from '~icons/lucide/activity'
import Bot from '~icons/lucide/bot'
import Phone from '~icons/lucide/phone'
import Search from '~icons/lucide/search'
import { cx } from '../../lib/cx.js'
import { HERO } from './content.js'
import { Reveal } from './Reveal.jsx'
import { AgentCards, MacWindow } from './AgentCards.jsx'
import { useLoop } from './useLoop.js'
import { ScaleToFit } from './ScaleToFit.jsx'
import { SampleNote } from './SampleLabel.jsx'
import { Mascot } from './Mascot.jsx'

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
      // The mascot's walk gets at least ¾ of a screen of scrolling, so on a short phone hero it
      // doesn't dash across in one flick.
      el.style.setProperty('--w', clamp(window.scrollY / Math.max(pinAt, vh * 0.75)).toFixed(3))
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
    <section ref={ref} data-nav-tone="sky" aria-labelledby="hero-title" className="hero hero-sky relative -mt-17 overflow-hidden pt-17">
      <div className="hero-stage relative">
        <SkyDecor />

        {/* No eyebrow or reassurance line (landing premium pass, 20 Dec 2026): the headline starts
            where the eyebrow was, and the dashboard comes higher up the first screen. */}
        <div className="hero-copy relative mx-auto flex max-w-5xl flex-col items-center justify-center px-4 pt-10 pb-8 text-center lg:pt-12 lg:pb-9">
          <Reveal
            as="h1"
            index={0}
            id="hero-title"
            className="max-w-4xl text-[2.75rem] leading-[1.02] font-semibold tracking-[-0.045em] text-balance text-dark-1 sm:text-6xl lg:text-[4.5rem]"
          >
            {HERO.headline}
          </Reveal>
          <Reveal as="p" index={1} className="mt-5 max-w-xl text-[17px] leading-[1.55] text-pretty text-text/80 sm:mt-6 sm:text-xl">
            {HERO.offer}
          </Reveal>
          <Reveal index={2} className="mt-7 flex flex-wrap justify-center gap-3 sm:mt-8 sm:gap-4">
            <a href="/demo" className="hero-primary a-colors inline-flex min-h-13 items-center gap-2.5 rounded-pill px-7 text-base font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-navy sm:min-h-14 sm:px-8 sm:text-lg">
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
                <SampleNote as="span" />
              </p>
            </div>
            <AgentCards />
          </div>
          <p className="relative z-10 mt-4 hidden text-center lg:block">
            <SampleNote as="span" />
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

// Status colours as in the real leads table (features/leads/StatusMenu.jsx).
const TONE = {
  New: 'bg-blue-tint text-blue-ink',
  Assigned: 'bg-soft-2 text-text',
  'In progress': 'bg-purple/10 text-purple',
  'Follow-up due': 'bg-due-bg text-due-ink',
  Overdue: 'bg-danger-bg text-danger',
  Booked: 'bg-mint text-booked-ink',
}

// Lead, channel, request, status, owner, due (fictional people and requests).
const ROWS = [
  ['Maya Chen', 'Website', 'Saturday availability', 'New', 'Jordan', '2:00 pm'],
  ['Omar Haddad', 'Phone', 'Callback after 5 pm', 'In progress', 'Sam', '5:30 pm'],
  ['Priya Nair', 'WhatsApp', 'Quote for two rooms', 'Follow-up due', 'Jordan', '6:00 pm'],
  ['Lucas Martin', 'Website', 'Thursday 10:30 visit', 'Booked', 'Alex', 'Done'],
  ['Dana Lee', 'Phone', 'Cleaning next week', 'Assigned', 'Sam', 'Tomorrow'],
  ['Noah Patel', 'WhatsApp', 'Opening hours', 'Overdue', 'Alex', 'Yesterday'],
]

// The real channel icons: WhatsApp's own logo, Lucide for phone and website.
function Channel({ name }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-text">
      {name === 'WhatsApp' ? <BrandIcon name="whatsapp" className="size-3.5" /> : <UiIcon name={name === 'Phone' ? 'phone' : 'website'} className="size-3.5 text-text-2" />}
      {name}
    </span>
  )
}

// The admin panel's own menu (layouts/DashboardLayout.jsx), with Leads open.
const NAV = [
  ['Overview', LayoutGrid],
  ['Businesses', Building2],
  ['Leads', Users],
  ['Activity', Activity],
  ['Agents', Bot],
  ['Voice agent', Phone],
]

const TILES = [
  ['Open', '12', 'price-blue'],
  ['In progress', '4', 'price-lilac'],
  ['Overdue', '2', 'price-peach'],
  ['Done', '9', 'dash-tile-mint'],
]

const NEW_LEAD = ['Grace Kim', 'Website', 'Pricing question', 'New', 'Jordan', 'Just now']

/**
 * The live loop for the mobile copy: a new website lead arrives at the top, Maya Chen moves from
 * New to In progress to Booked, and a soft highlight walks down the rows.
 */
function liveRows(step) {
  const maya = [...ROWS[0]]
  if (step >= 2) maya[3] = 'In progress'
  if (step >= 4) [maya[3], maya[5]] = ['Booked', 'Sat 10 am']
  const rows = [maya, ...ROWS.slice(1)]
  return step >= 1 ? [NEW_LEAD, ...rows.slice(0, -1)] : rows
}

/**
 * The centre dashboard, drawn like the real Deskavo admin panel's Leads screen (sidebar, top bar,
 * summary tiles, view tabs, the leads table) with fictional people. Frontend only: no live data.
 * `full` shows every column and the sidebar whatever the screen size (the mobile copy is drawn at
 * desktop width and scaled down); `step` (mobile only) plays the live loop.
 */
function AppWindow({ full = false, step = null }) {
  const live = step !== null
  const rows = live ? liveRows(step) : ROWS
  const show = (cls, display = 'table-cell') => (full ? display : `hidden ${cls}`)
  return (
    <div role="img" aria-label="Preview of the Deskavo admin dashboard: today's website, phone and WhatsApp leads with their status, owner and due time">
      <MacWindow large className={full ? 'border-purple/30!' : undefined}>
        <div aria-hidden="true" className="flex text-left text-[13px]">
          <div className={cx('w-44 shrink-0 border-r-[0.5px] border-line-3 bg-soft/60 p-2.5', show('md:block', 'block'))}>
            <div className="mb-3 flex items-center gap-2 px-1.5 py-0.5 font-semibold text-text-strong">
              <img src={mark} alt="" width="46" height="56" className="h-4 w-auto" />
              Deskavo
            </div>
            <p className="mb-1 px-2 text-[10px] font-medium tracking-wide text-text-2 uppercase">Admin panel</p>
            {NAV.map(([label, NavIcon]) => (
              <div key={label} className={cx('mb-0.5 flex items-center gap-2 rounded-[9px] px-2 py-1.5', label === 'Leads' ? 'bg-purple/10 font-medium text-text-strong' : 'text-text')}>
                <NavIcon className="size-3.5 shrink-0 text-text-2" aria-hidden="true" /> {label}
              </div>
            ))}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-3 border-b-[0.5px] border-line-3 px-3 py-2">
              <span className={cx('flex min-w-0 flex-1 items-center gap-1.5 rounded-pill border-[0.5px] border-line-3 px-2.5 py-1 text-text-2', show('sm:flex', 'flex'))}>
                <Search className="size-3.5 shrink-0" aria-hidden="true" /> Search leads
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <AvatarStack names={['Sam', 'Alex', 'Jordan']} className="size-5" />
                <span className={cx('rounded-pill border-[0.5px] border-line-3 px-2.5 py-0.5 text-text', show('sm:inline', 'inline'))}>Share</span>
              </span>
            </div>

            <div className="px-3 pt-2.5">
              <p className="text-[15px] font-semibold text-text-strong">Leads</p>
              <div className={cx('mt-2 grid-cols-4 gap-1.5', show('sm:grid', 'grid'))}>
                {TILES.map(([label, value, tint]) => (
                  <div key={label} className={cx('dash-tile rounded-[10px] px-2 py-1.5', tint)}>
                    <p className="text-[11px] text-text-2">{label}</p>
                    <p className="font-mono text-[15px] font-semibold text-text-strong">{value}</p>
                  </div>
                ))}
              </div>
              <div className="mt-2 flex gap-3 border-b-[0.5px] border-line-3 text-[12px]">
                {['Open', 'Overdue', 'Done', 'Mine', 'All'].map((t) => (
                  <span key={t} className={cx('-mb-px pb-1.5', t === 'Open' ? 'border-b-2 border-blue font-medium text-text-strong' : 'text-text-2')}>
                    {t}
                  </span>
                ))}
              </div>
            </div>

            <table className="w-full table-fixed border-collapse">
              <thead>
                <tr className="text-left text-[12px] text-text-2">
                  <th className="w-[27%] px-3 py-1.5 font-medium">Lead</th>
                  <th className={cx('w-[15%] px-2 py-1.5 font-medium', show('sm:table-cell'))}>Channel</th>
                  <th className={cx('px-2 py-1.5 font-medium', show('md:table-cell'))}>Request</th>
                  <th className="w-[19%] px-2 py-1.5 font-medium">Status</th>
                  <th className={cx('w-[13%] px-2 py-1.5 font-medium', show('xl:table-cell'))}>Owner</th>
                  <th className="w-[15%] px-2 py-1.5 font-medium">Due</th>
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
                      status === 'Overdue' && 'bg-danger-bg/30',
                    )}
                  >
                    <td className="px-3 py-[6px]">
                      <span className="flex min-w-0 items-center gap-2 font-medium text-text-strong">
                        <Avatar name={name} className="size-5" />
                        <span className="truncate">{name}</span>
                      </span>
                    </td>
                    <td className={cx('truncate px-2', show('sm:table-cell'))}>
                      <Channel name={channel} />
                    </td>
                    <td className={cx('truncate px-2 text-text-2', show('md:table-cell'))}>{request}</td>
                    <td className="px-2">
                      <span key={status} className={cx('rounded-pill px-2 py-0.5 text-[11.5px] font-medium whitespace-nowrap', TONE[status], live && 'agent-in inline-block')}>{status}</span>
                    </td>
                    <td className={cx('px-2', show('xl:table-cell'))}>
                      <span className="flex min-w-0 items-center gap-1.5 text-text">
                        <Avatar name={owner} className="size-4" />
                        <span className="truncate">{owner}</span>
                      </span>
                    </td>
                    <td className={cx('truncate px-2', status === 'Overdue' ? 'font-medium text-danger' : 'text-text-2')}>{due}</td>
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
