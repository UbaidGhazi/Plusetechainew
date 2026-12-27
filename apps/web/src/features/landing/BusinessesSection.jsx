import { useEffect, useRef, useState } from 'react'
import { planByCode } from '@pulse/shared'
import { buttonClasses } from '../../components/ui/buttonStyles.js'
import { BrandIcon, UiIcon } from '../../components/BrandIcon.jsx'
import { Avatar } from './Avatar.jsx'
import { BusinessLogo } from './BusinessLogo.jsx'
import { cx } from '../../lib/cx.js'
import { LineIcon as Icon } from '../../components/LineIcon.jsx'
import { LINE_ICONS as I } from '../../components/lineIcons.js'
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

export function BusinessesSection() {
  const [index, setIndex] = useState(0)
  const [picked, setPicked] = useState(false)
  const [visible, setVisible] = useState(false)
  const [reading, setReading] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    if (!('IntersectionObserver' in window)) return
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.3 })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    // A new business every two seconds while in view. None with Reduce Motion on, while the mouse is
    // on the record, or once one is picked.
    if (!visible || picked || reading || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const id = setInterval(() => setIndex((i) => (i + 1) % BUSINESSES.length), 2000)
    return () => clearInterval(id)
  }, [visible, picked, reading])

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

        <div
          ref={ref}
          onPointerEnter={(e) => e.pointerType === 'mouse' && setReading(true)}
          onPointerLeave={() => setReading(false)}
          className="mx-auto mt-10 max-w-6xl md:mt-24"
        >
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
