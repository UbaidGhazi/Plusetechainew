import { useEffect, useRef, useState } from 'react'
import { cx } from '../../lib/cx.js'
import { INDUSTRIES } from './content.js'

// "Industries" (website review page 8; redesigned 16 Dec 2026 after the reference features grid):
// the ten kinds of service business Deskavo is for. Each card has the industry and what it uses
// Deskavo for at the top, and under it a small picture of that request (sample data, decoration
// only: the words say the same). Cards are sky blue glass; three are navy with a sky blue glow for
// contrast. Desktop: a grid where two cards run tall (cards fill it column by column: 2, 3, 2 and 3).
// Phones: a carousel that swipes, with arrow buttons and dots. Administrative inquiries only: no advice.

// Each card's picture, by industry name. Order and layout follow INDUSTRIES.items.
const CARDS = {
  'Real estate': { tall: true, Picture: RealEstate },
  Cleaning: { Picture: Cleaning },
  Automotive: { navy: true, Picture: Automotive },
  Dental: { Picture: Dental },
  Restaurants: { tall: true, Picture: Restaurants },
  'Plumbing and HVAC': { Picture: Plumbing },
  Travel: { navy: true, Picture: Travel },
  'Professional services': { navy: true, Picture: Intake },
  'Beauty and wellness': { Picture: Beauty },
  Retail: { Picture: Retail },
}

const ARROW = { prev: 'M10 3.5 5.5 8l4.5 4.5', next: 'M6 3.5 10.5 8 6 12.5' }

export function IndustriesSection() {
  const items = INDUSTRIES.items
  const row = useRef(null)
  const [current, setCurrent] = useState(0)

  // Phones: which card is centred in the carousel. The browser does the swiping and snapping
  // (CSS scroll snap); an IntersectionObserver says which card sits in the middle, so nothing is
  // measured while the finger moves and the cards re-render only when the centred one changes.
  useEffect(() => {
    const el = row.current
    if (!el || typeof IntersectionObserver !== 'function') return
    const seen = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setCurrent([...el.children].indexOf(e.target))
        }
      },
      // A thin band down the middle of the row: the card crossing it is the centred one.
      { root: el, rootMargin: '0px -45% 0px -45%', threshold: 0 },
    )
    for (const card of el.children) seen.observe(card)
    return () => seen.disconnect()
  }, [items.length])

  const show = (i) => {
    const el = row.current
    const card = el?.children[i]
    if (!card) return
    setCurrent(i)
    el.scrollTo?.({ left: card.offsetLeft - (el.clientWidth - card.offsetWidth) / 2, behavior: 'smooth' })
  }

  return (
    <section id="industries" aria-labelledby="industries-title" className="ind-bg scroll-mt-16 overflow-x-clip">
      <div className="mx-auto max-w-7xl px-4 py-16 md:px-12 md:py-28">
        <div className="text-center">
          <span className="inline-block text-sm font-medium text-text-2">{INDUSTRIES.tag}</span>
          <h2 id="industries-title" className="mx-auto mt-3 text-[1.9rem] leading-[1.1] font-semibold tracking-[-0.035em] text-balance text-navy md:mt-4 md:text-[3.25rem]">
            {INDUSTRIES.headline}
          </h2>
          <p className="mx-auto mt-3 max-w-2xl text-base leading-[1.55] text-text-2 md:mt-4 md:text-lg">{INDUSTRIES.sub}</p>
        </div>

        <ul
          ref={row}
          className="relative -mx-4 mt-10 flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain scroll-px-[11vw] px-[11vw] pb-2 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0 md:mt-16 lg:grid-flow-col-dense lg:grid-cols-4 lg:grid-rows-3"
        >
          {items.map((i, n) => {
            const card = CARDS[i.name] ?? {}
            const Picture = card.Picture
            return (
              <li
                key={i.name}
                className={cx(
                  // contain: a card's repaint never spreads to its neighbours while swiping.
                  'ind-card flex w-[78vw] max-w-[20rem] shrink-0 snap-center snap-always flex-col overflow-hidden rounded-[22px] p-5 [contain:layout_paint] motion-safe:transition-opacity motion-safe:duration-300 sm:w-auto sm:max-w-none md:p-6',
                  card.tall && 'lg:row-span-2',
                  card.navy ? 'ind-card-navy' : 'ind-card-light',
                  n !== current && 'max-sm:opacity-60',
                )}
              >
                <h3 className="ind-name font-display text-[1.125rem] font-semibold tracking-[-0.015em]">{i.name}</h3>
                <p className="ind-use mt-1 text-[0.9375rem] leading-[1.5]">{i.use}</p>
                {Picture && (
                  <div aria-hidden="true" className={cx('ind-pic relative mt-5 flex flex-1 items-end', card.tall ? 'min-h-40' : 'min-h-32')}>
                    <Picture />
                  </div>
                )}
              </li>
            )
          })}
        </ul>

        {/* Phones: arrows and dots for the carousel. */}
        <div className="mt-5 flex items-center justify-center gap-4 sm:hidden">
          <button type="button" onClick={() => show(current - 1)} disabled={current === 0} aria-label="Previous industry" className="ind-arrow">
            <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true"><path d={ARROW.prev} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <div className="flex items-center gap-1.5">
            {items.map((i, n) => (
              <button
                key={i.name}
                type="button"
                onClick={() => show(n)}
                aria-label={`Show ${i.name}`}
                aria-current={n === current ? 'true' : undefined}
                className={cx('ind-dot h-2 rounded-pill transition-all duration-300', n === current ? 'ind-dot-on w-5' : 'w-2')}
              />
            ))}
          </div>
          <button type="button" onClick={() => show(current + 1)} disabled={current === items.length - 1} aria-label="Next industry" className="ind-arrow">
            <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true"><path d={ARROW.next} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
        </div>
        <p className="sr-only sm:hidden" aria-live="polite">{`${current + 1} of ${items.length}: ${items[current].name}`}</p>

        <p className="mt-8 text-center text-sm text-text-2">
          {INDUSTRIES.note} <span className="whitespace-nowrap">Pictures use sample data.</span>
        </p>
      </div>
    </section>
  )
}

/* ---------- The pictures (sample data) ---------- */

/** A dark notification pill, like a phone's banner. */
function Notice({ label, text, className }) {
  return (
    <div className={cx('ind-notice w-full rounded-[14px] px-3.5 py-2.5', className)}>
      <p className="text-[10px] font-medium tracking-[0.06em] text-white/55">{label}</p>
      <p className="mt-0.5 text-[13px] font-medium text-white">{text}</p>
    </div>
  )
}

/** A small white panel inside a picture. */
function Panel({ className, children }) {
  return <div className={cx('ind-panel w-full rounded-[14px] p-3 text-[12.5px]', className)}>{children}</div>
}

function Row({ left, right, strong, dim }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className={cx('truncate', dim ? 'text-text-2' : 'text-text-strong')}>{left}</span>
      <span className={cx('shrink-0', strong ? 'font-medium text-blue-ink' : 'text-text-2')}>{right}</span>
    </div>
  )
}

function Chip({ tone = 'blue', children }) {
  return <span className={cx('ind-chip inline-flex items-center rounded-pill px-2 py-0.5 text-[11px] font-medium', `ind-chip-${tone}`)}>{children}</span>
}

function RealEstate() {
  return (
    <div className="flex w-full flex-col gap-3">
      <Notice label="NEW VIEWING REQUEST" text="2 Maple Ave · Sat 11 am" />
      <Panel>
        <p className="mb-1 text-[11px] font-medium text-text-2">Viewing requests</p>
        {[
          ['2 Maple Ave', 'Sat 11 am', true],
          ['48 Oak St, unit 3', 'Sun 2 pm'],
          ['17 Lake Rd', 'Mon 6 pm'],
          ['90 King St W', 'Tue 5 pm'],
        ].map(([a, t, on]) => (
          <div key={a} className="flex items-center gap-2 border-t-[0.5px] border-line-3 py-2 first:border-t-0">
            <span className={cx('size-3 shrink-0 rounded-pill border', on ? 'border-blue' : 'border-line-4')} />
            <span className={cx('flex-1 truncate', on ? 'text-text-strong' : 'text-text-2')}>{a}</span>
            <span className={on ? 'font-medium text-blue-ink' : 'text-text-2'}>{t}</span>
          </div>
        ))}
      </Panel>
      <Panel className="flex items-center justify-between max-sm:hidden">
        <span className="text-text-2">Buyer or seller?</span>
        <Chip>Buyer</Chip>
      </Panel>
    </div>
  )
}

function Cleaning() {
  return (
    <Panel>
      <Row left="Deep clean · 3 bed" right={<Chip tone="peach">Quote</Chip>} />
      <Row left="Move-out clean" right="Fri" dim />
      <Row left="Office, weekly" right="Mon" dim />
    </Panel>
  )
}

function Automotive() {
  return (
    <div className="w-full">
      <div className="ind-dark-panel rounded-[14px] p-3 text-[12.5px]">
        <div className="flex items-center gap-2">
          <span className="ind-rec size-2 rounded-pill" />
          <span className="font-medium text-white">Service call</span>
          <span className="ml-auto text-white/55">2:14</span>
        </div>
        <p className="mt-2 text-white/75">“Brakes are squeaking, can you look at it this week?”</p>
        <div className="mt-2.5 flex gap-1.5">
          <Chip tone="glass">Brake check</Chip>
          <Chip tone="glass">Callback 4 pm</Chip>
        </div>
      </div>
    </div>
  )
}

function Dental() {
  return (
    <Panel>
      <p className="text-[11px] font-medium text-text-2">Scheduling request</p>
      <p className="mt-1 text-[14px] font-medium text-text-strong">Cleaning · Tue morning</p>
      <div className="mt-2 flex items-center justify-between">
        <span className="text-text-2">Staff confirms</span>
        <Chip tone="peach">Pending</Chip>
      </div>
    </Panel>
  )
}

function Restaurants() {
  const slots = ['6:00', '6:30', '7:00', '7:30', '8:00', '8:30']
  return (
    <div className="flex w-full flex-col gap-3">
      <Panel>
        <p className="text-[11px] font-medium text-text-2">Reservation request</p>
        <p className="mt-1 text-[15px] font-semibold text-text-strong">Table for 4 · Friday</p>
        <div className="mt-3 grid grid-cols-3 gap-1.5">
          {slots.map((s) => (
            <span key={s} className={cx('rounded-[8px] py-1.5 text-center text-[12px]', s === '7:30' ? 'ind-slot-on font-semibold' : 'ind-slot')}>
              {s}
            </span>
          ))}
        </div>
      </Panel>
      <Panel className="max-sm:hidden">
        <p className="text-[11px] font-medium text-text-2">Common questions</p>
        <Row left="Patio open?" right="Answered" />
        <Row left="Gluten-free menu?" right="Answered" />
        <Row left="Parking nearby?" right="Answered" />
      </Panel>
      <Notice label="NEW REQUEST" text="Table for 4 · Fri 7:30 pm" />
    </div>
  )
}

function Plumbing() {
  return (
    <div className="flex w-full flex-col gap-2">
      <div className="ind-urgent rounded-[14px] px-3.5 py-2.5">
        <p className="text-[10px] font-medium tracking-[0.06em] text-white/60">URGENT · 11:42 PM</p>
        <p className="mt-0.5 text-[13px] font-medium text-white">No heat, furnace not starting</p>
      </div>
      <div className="flex gap-1.5">
        <Chip tone="glass">Callback requested</Chip>
        <Chip tone="glass">On-call tech</Chip>
      </div>
    </div>
  )
}

function Travel() {
  return (
    <Panel>
      <div className="flex items-center justify-between">
        <p className="text-[14px] font-medium text-text-strong">Lisbon · 2 adults</p>
        <Chip>Inquiry</Chip>
      </div>
      <Row left="Dates" right="May 12 – 19" dim />
      <Row left="Next step" right="Consultation" strong />
    </Panel>
  )
}

function Intake() {
  return (
    <Panel>
      <p className="mb-1 text-[11px] font-medium text-text-2">New client intake</p>
      {['Name and contact', 'Type of matter', 'Best time to call'].map((t) => (
        <div key={t} className="flex items-center gap-2 py-1">
          <span className="ind-check flex size-3.5 items-center justify-center rounded-[4px] text-[9px] text-white">✓</span>
          <span className="text-text-strong">{t}</span>
        </div>
      ))}
    </Panel>
  )
}

function Beauty() {
  return (
    <Panel>
      <p className="text-[11px] font-medium text-text-2">Booking request</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <Chip>Haircut</Chip>
        <Chip>Sat 10:00</Chip>
        <Chip tone="peach">With Maya</Chip>
      </div>
      <p className="mt-2 text-text-2">The team confirms the time.</p>
    </Panel>
  )
}

function Retail() {
  return (
    <div className="flex w-full flex-col gap-2 text-[12.5px]">
      <span className="ind-bubble-in self-start rounded-[12px] px-3 py-1.5">Do you have this in medium?</span>
      <span className="ind-bubble-out self-end rounded-[12px] px-3 py-1.5">Yes, at the Main St store.</span>
    </div>
  )
}
