import { useEffect, useRef, useState } from 'react'
import { planByCode } from '@pulse/shared'
import { buttonClasses } from '../../components/ui/buttonStyles.js'
import { BrandIcon, UiIcon } from '../../components/BrandIcon.jsx'
import { Avatar } from './Avatar.jsx'
import { BusinessLogo } from './BusinessLogo.jsx'
import { cx } from '../../lib/cx.js'
import { BUSINESSES_INTRO } from './content.js'
import { ScaleToFit } from './ScaleToFit.jsx'

// "One dashboard": a business record in the style of the staff app, with a switcher across a few
// example businesses. It moves to the next business every few seconds while on screen, until the
// visitor picks one. Sample data only (synthetic names, numbers and contacts).

const BUSINESSES = [
  {
    id: 'maple',
    name: 'Maple Grove Realty',
    initials: 'MG',
    tone: 'from-booked-ink to-mint-2',
    industry: 'Real estate management',
    plan: 'website_lead_desk',
    email: 'leads@maplegrove.test',
    location: 'Toronto, ON',
    staff: 'Mia, Leo',
    last: '6 minutes ago',
    summary: 'Most leads ask about viewings and rental availability. Weekend inquiries doubled this month; two viewings wait for a callback.',
    channels: ['Website chat', 'WhatsApp'],
    upcoming: ['Viewing callback', 'Thu, 10:40 am'],
    usage: ['Chats', 132, 200],
    step: 2,
    activity: [
      ['Mia', 'confirmed a', 'viewing for unit 4B', '6 min ago'],
      ['Assistant', 'answered a', 'pet policy question', '1 hour ago'],
      ['Leo', 'called back a', 'rental lead', '3 hours ago'],
    ],
  },
  {
    id: 'harbour',
    name: 'Harbour Group',
    initials: 'HG',
    tone: 'from-blue-ink to-blue-tint',
    industry: 'Home services, two locations',
    plan: 'ai_receptionist',
    email: 'a.callbacks@harbour.test',
    location: 'Halifax, NS',
    staff: 'Hana, Omar, Priya',
    last: '12 minutes ago',
    summary: 'Callers mostly want quotes and opening hours. After-hours calls get callback summaries; Business B is near its minutes alert.',
    channels: ['Phone', 'Callback inbox'],
    upcoming: ['Quote callback', 'Today, 5:30 pm'],
    usage: ['Minutes', 164, 200],
    step: 3,
    activity: [
      ['Assistant', 'took a', 'callback request', '12 min ago'],
      ['Omar', 'assigned a', 'quote lead to Hana', '1 hour ago'],
      ['Priya', 'closed an', 'overdue lead', 'Yesterday'],
    ],
  },
  {
    id: 'smile',
    name: 'Bright Smile Dental',
    initials: 'BS',
    tone: 'from-assigned-ink to-assigned-bg',
    industry: 'Dental clinic',
    plan: 'booking_assist',
    email: 'front@brightsmile.test',
    location: 'Calgary, AB',
    staff: 'Dana, Ravi',
    last: '25 minutes ago',
    summary: 'New patients prefer early mornings. Every request is confirmed by the front desk; three wait for a reply today.',
    channels: ['Booking page', 'Website chat'],
    upcoming: ['Cleaning request', 'Fri, 9:00 am'],
    usage: ['Requests', 58, 100],
    step: 1,
    activity: [
      ['Dana', 'confirmed a', 'cleaning request', '25 min ago'],
      ['Assistant', 'collected a', 'new patient request', '2 hours ago'],
      ['Ravi', 'added a note to', 'a follow-up', 'Yesterday'],
    ],
  },
  {
    id: 'northside',
    name: 'Northside Plumbing',
    initials: 'NP',
    tone: 'from-due-ink to-due-bg',
    industry: 'Plumbing and repairs',
    plan: 'phone_web_lead_desk',
    email: 'jobs@northside.test',
    location: 'Ottawa, ON',
    staff: 'Ella, Noah',
    last: '1 hour ago',
    summary: 'Urgent leak calls peak in the evening. Phone and website leads share one list, each with an owner and a due time.',
    channels: ['Phone', 'Website chat'],
    upcoming: ['Leak inspection callback', 'Today, 6:00 pm'],
    usage: ['Minutes', 96, 200],
    step: 2,
    activity: [
      ['Assistant', 'answered an', 'after-hours call', '1 hour ago'],
      ['Ella', 'booked a', 'repair visit', '4 hours ago'],
      ['Noah', 'replied to a', 'website lead', 'Yesterday'],
    ],
  },
]

const STEPS = 5

// Each channel chip's interface icon (WhatsApp shows its own logo instead).
const CHANNEL_ICON = { Phone: 'phone', 'Website chat': 'chat', 'Booking page': 'calendar', 'Callback inbox': 'inbox' }

function Icon({ d, className = 'size-4' }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className={cx('shrink-0 text-text-2', className)}>
      <path d={d} stroke="currentColor" strokeWidth="1.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

const I = {
  star: 'M8 2.5l1.7 3.4 3.8.6-2.7 2.6.6 3.8L8 11.1l-3.4 1.8.6-3.8-2.7-2.6 3.8-.6z',
  mail: 'M2.5 4.5h11v7h-11zM2.5 4.5 8 9l5.5-4.5',
  note: 'M4 2.5h5.5L12 5v8.5H4zM9.5 2.5V5H12M6 8.5h4M8 6.5v4',
  task: 'M3 3h10v10H3zM5.5 8l2 2 3-3.5',
  send: 'M2.5 8 13.5 3l-3 10.5-2.5-4.5zM8 9l5.5-6',
  more: 'M8 3.5v.1M8 8v.1M8 12.5v.1',
  id: 'M2.5 3.5h11v9h-11zM5 7h2.5M5 9.5h4',
  building: 'M4 13.5V2.5h8v11M6.5 5h1M8.5 5h1M6.5 7.5h1M8.5 7.5h1M7 13.5v-2.5h2v2.5',
  at: 'M10.5 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zm0 0v1a1.5 1.5 0 0 0 3 0V8a5.5 5.5 0 1 0-2.2 4.4',
  pin: 'M8 14s4.5-4 4.5-7.5a4.5 4.5 0 0 0-9 0C3.5 10 8 14 8 14zM8 8a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  people: 'M6 7.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM2.5 13c0-2 1.6-3.5 3.5-3.5S9.5 11 9.5 13M10.5 7.5a1.8 1.8 0 1 0 0-3.6M11.5 9.6c1.2.4 2 1.6 2 3.4',
  clock: 'M8 4.5V8l2.5 1.5M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12z',
  grid: 'M3 3h4v4H3zM9 3h4v4H9zM3 9h4v4H3zM9 9h4v4H9z',
  pulse: 'M2 8h3l2-4 2 8 2-4h3',
  calendar: 'M3 4h10v9H3zM3 6.5h10M5.5 2.5v3M10.5 2.5v3',
  spark: 'M8 2.5 9.2 6.8 13.5 8l-4.3 1.2L8 13.5 6.8 9.2 2.5 8l4.3-1.2z',
  chat: 'M3 3.5h10v7H7l-3 2.5v-2.5H3z',
}

export function BusinessesSection() {
  const [index, setIndex] = useState(0)
  const [picked, setPicked] = useState(false)
  const [visible, setVisible] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    if (!('IntersectionObserver' in window)) return
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.3 })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    // A new business every second while in view; none with Reduce Motion on, or once one is picked.
    if (!visible || picked || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const id = setInterval(() => setIndex((i) => (i + 1) % BUSINESSES.length), 1000)
    return () => clearInterval(id)
  }, [visible, picked])

  const b = BUSINESSES[index]

  return (
    <section id="businesses" aria-labelledby="businesses-title" className="biz-bg relative scroll-mt-16 overflow-hidden">
      <div aria-hidden="true" className="biz-lines pointer-events-none absolute inset-x-0 top-[38%] h-72" />
      <div className="relative mx-auto max-w-7xl px-4 pt-14 pb-14 md:px-10 md:pt-28 md:pb-28">
        <div className="mx-auto max-w-4xl text-center">
          <span className="biz-tag inline-block rounded-pill px-3 py-1 text-sm font-medium text-blue-ink">{BUSINESSES_INTRO.tag}</span>
          <h2 id="businesses-title" className="mt-5 text-[1.75rem] text-navy leading-[1.15] font-semibold tracking-[-0.03em] text-balance md:mt-6 md:text-[2.75rem] md:leading-[1.1]">
            {BUSINESSES_INTRO.headline}
          </h2>
          <p className="mx-auto mt-3 max-w-3xl text-base leading-[1.55] text-pretty text-text-2 md:mt-4 md:text-xl">{BUSINESSES_INTRO.sub}</p>
          <a href="/demo" className={buttonClasses({ variant: 'secondary', className: 'mt-8' })}>{BUSINESSES_INTRO.cta}</a>
        </div>

        <div ref={ref} className="mx-auto mt-10 max-w-6xl md:mt-24">
          <div role="group" aria-label="Example businesses" className="flex flex-wrap justify-center gap-2">
            {BUSINESSES.map((x, i) => (
              <button
                key={x.id}
                type="button"
                aria-pressed={i === index}
                onClick={() => {
                  setIndex(i)
                  setPicked(true)
                }}
                className={cx(
                  'a-colors inline-flex min-h-11 items-center gap-2 rounded-pill border-[0.5px] px-3.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue',
                  i === index ? 'border-navy bg-navy text-white' : 'biz-chip text-text hover:bg-white',
                )}
              >
                <BusinessLogo id={x.id} className="size-5" />
                {x.name}
              </button>
            ))}
          </div>
          <div className="mb-4" />

          <div className="relative">
            <div aria-hidden="true" className="biz-glow pointer-events-none absolute -inset-10" />
            {/* The desktop layout, scaled down to fit on tablets. Phones (under 640 px wide: 608 px of space) get a
                stacked layout at full size instead, since the scaled picture is too small to read. */}
            <ScaleToFit width={900} fluidBelow={608}>
              <article
                key={b.id}
                aria-label={`Example business record: ${b.name}`}
                className="biz-in biz-glass relative grid gap-6 rounded-[24px] p-5 sm:grid-cols-[19rem_minmax(0,1fr)] sm:gap-8 sm:p-7"
              >
                <Profile b={b} />
                <Highlights b={b} />
              </article>
            </ScaleToFit>
          </div>
        </div>
      </div>
    </section>
  )
}

function Profile({ b }) {
  const plan = planByCode(b.plan)
  const rows = [
    [I.id, 'Business', b.name],
    [I.building, 'Industry', b.industry],
    [I.grid, 'Plan', plan.name],
    [I.at, 'Inbox', <span key="e" className="rounded-control border-[0.5px] border-blue/40 px-1.5 py-0.5 text-blue-ink">{b.email}</span>],
    [I.pin, 'Location', b.location],
    [I.people, 'Staff', b.staff],
    [I.clock, 'Last activity', b.last],
  ]
  return (
    <div className="min-w-0">
      <div className="flex items-start justify-between">
        <BusinessLogo id={b.id} className="size-14" />
        <Icon d={I.star} className="size-5" />
      </div>
      <h3 className="mt-4 text-2xl font-medium tracking-[-0.02em]">{b.name}</h3>
      <div aria-hidden="true" className="mt-4 flex flex-wrap gap-2">
        <span className="inline-flex items-center gap-2 rounded-pill border-[0.5px] border-line-3 bg-page px-3.5 py-1.5 text-sm text-text shadow-[0_1px_2px_rgb(16_17_18/0.05)]">
          <Icon d={I.mail} /> Message staff
        </span>
        {[I.note, I.task, I.send, I.more].map((d) => (
          <span key={d} className="flex size-8 items-center justify-center rounded-pill border-[0.5px] border-line-3 bg-page shadow-[0_1px_2px_rgb(16_17_18/0.05)]">
            <Icon d={d} />
          </span>
        ))}
      </div>
      <p className="mt-6 flex items-center gap-1.5 text-sm text-text-2">
        <Icon d="M4.5 6.5 8 10l3.5-3.5" /> Details
      </p>
      <dl className="mt-3 space-y-3 text-sm">
        {rows.map(([d, label, value]) => (
          <div key={label} className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-2">
            <dt className="flex items-center gap-2 truncate text-text-2"><Icon d={d} /> {label}</dt>
            <dd className="truncate text-text-strong">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function Card({ title, icon, className, children }) {
  return (
    <div className={cx('biz-card rounded-card p-4', className)}>
      <div className="flex items-center justify-between text-sm text-text-2">
        {title}
        <Icon d={icon} />
      </div>
      <div className="mt-4">{children}</div>
    </div>
  )
}

function Highlights({ b }) {
  const [unit, used, total] = b.usage
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-2 font-medium text-text-strong"><Icon d={I.grid} /> Highlights</p>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Card title="Summary" icon={I.spark} className="biz-summary col-span-2">
          <p className="line-clamp-2 text-[15px] text-text-strong">{b.summary}</p>
        </Card>
        <Card title="Channels" icon={I.chat}>
          <div className="flex flex-wrap gap-1.5">
            {b.channels.map((c) => (
              <span key={c} className="inline-flex items-center gap-1 rounded-pill bg-blue-tint px-2 py-0.5 text-xs font-medium text-blue-ink">
                {c === 'WhatsApp' ? <BrandIcon name="whatsapp" className="size-3" /> : <UiIcon name={CHANNEL_ICON[c] ?? 'chat'} className="size-3" />}
                {c}
              </span>
            ))}
          </div>
        </Card>
        <Card title="Upcoming" icon={I.calendar}>
          <p className="truncate text-text-strong">{b.upcoming[0]}</p>
          <p className="text-sm text-text-2">{b.upcoming[1]}</p>
        </Card>
        <Card title={`${unit} this month`} icon={I.pulse}>
          <p className="text-text-strong">
            <span className="font-mono">{used}</span> <span className="text-sm text-text-2">of {total}</span>
          </p>
          <div className="mt-2 h-1.5 rounded-pill bg-soft-2">
            <div className={cx('h-full rounded-pill transition-[width] duration-700', used / total >= 0.8 ? 'bg-due-ink' : 'bg-blue')} style={{ width: `${(used / total) * 100}%` }} />
          </div>
        </Card>
        <Card title="Follow-up" icon={I.send}>
          <p className="text-text-strong">
            Step {b.step} <span className="text-sm text-text-2">of {STEPS}, staff reminder</span>
          </p>
          <div aria-hidden="true" className="mt-2 flex gap-1">
            {Array.from({ length: STEPS }, (_, i) => (
              <span key={i} className={cx('h-1.5 flex-1 rounded-pill', i < b.step ? 'bg-booked-ink' : 'bg-soft-2')} />
            ))}
          </div>
        </Card>
      </div>

      <p className="mt-7 flex items-center gap-2 font-medium text-text-strong">
        <Icon d={I.pulse} /> Activity <Icon d="M6 4l4 4-4 4" className="size-3.5" />
      </p>
      <ul className="biz-card mt-3 rounded-card px-4">
        {b.activity.map(([who, verb, what, when], i) => (
          <li key={what} className={cx('flex items-center gap-3 py-3 text-sm', i > 0 && 'border-t-[0.5px] border-line-3')}>
            {who === 'Assistant' ? (
              <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-pill bg-assigned-bg text-assigned-ink">
                <UiIcon name="bot" className="size-3.5" />
              </span>
            ) : (
              <Avatar name={who} className="size-6" />
            )}
            <span className="min-w-0 flex-1 truncate">
              <span className="font-medium text-text-strong">{who}</span> <span className="text-text-2">{verb}</span>{' '}
              <span className="text-text underline decoration-line-4 underline-offset-2">{what}</span>
            </span>
            <span className="shrink-0 text-text-2">{when}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
