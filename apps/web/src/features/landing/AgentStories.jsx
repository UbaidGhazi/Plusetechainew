import { useRef } from 'react'
import { BrandIcon, UiIcon } from '../../components/BrandIcon.jsx'
import { cx } from '../../lib/cx.js'
import { Avatar } from './Avatar.jsx'
import { useLoop } from './useLoop.js'

// The eight assistants, each shown in the platform it works in (agent concepts approved 20 Dec
// 2026, canvas "Deskavo agents: eight concepts"): a WhatsApp phone, a call screen, a clinic's
// website with the chat widget, a lead pipeline, a week calendar, a public review, an inbox and a
// post planner. Each plays its own short story on a loop while on screen (useLoop: with Reduce
// Motion on, the finished frame shows instead). Fictional people and businesses; decoration only:
// the panel beside it says the same in words.
// Two layouts: drawn 600 px wide beside the words on desktop, 360 px wide on phones (main part on
// top, the rest under it). The Agents section scales the drawing to fill its box.

export function AgentScene({ code, phone = false }) {
  const Story = STORIES[code]
  return (
    <div className={cx('relative text-left text-[12px] leading-snug text-text-strong', phone ? 'w-[360px]' : 'w-[600px]')}>
      <Story phone={phone} />
    </div>
  )
}

const card = 'rounded-[16px] border-[0.5px] border-line-3 bg-page scene-shadow'
const show = (on) => (on ? 'agent-in' : 'invisible')

/* ---------- 1. WhatsApp Lead Desk: a real WhatsApp chat, then the lead it becomes ---------- */

function WhatsAppStory({ phone }) {
  const ref = useRef(null)
  const { step } = useLoop(ref, 5, 1200)
  return (
    <div ref={ref} className={cx('relative flex gap-4', phone ? 'flex-col items-start pb-24' : 'items-center')}>
      <div className={cx('shrink-0 rounded-[34px] bg-dark-1 p-2 scene-shadow', phone ? 'w-[230px]' : 'w-[250px]')}>
        <div className="wa-wall flex h-[400px] flex-col overflow-hidden rounded-[27px]">
          <div className="wa-head flex items-center gap-2 px-3 pt-5 pb-2.5 text-white">
            <Avatar name="Priya Nair" className="size-7" />
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-semibold">Priya Nair</span>
              <span className="block text-[10px] opacity-80">online</span>
            </span>
            <UiIcon name="phone" className="size-4 opacity-90" />
          </div>
          <div className="flex flex-1 flex-col gap-1.5 px-2.5 py-3 text-[12px]">
            <p className={cx('max-w-[80%] self-start rounded-[9px] rounded-tl-[2px] bg-page px-2.5 py-1.5', show(step >= 1))}>
              Hi! Can I get a price for cleaning two rooms this Friday?
              <span className="block text-right text-[9px] text-text-2">6:02 pm</span>
            </p>
            <p className={cx('wa-out max-w-[82%] self-end rounded-[9px] rounded-tr-[2px] px-2.5 py-1.5', show(step >= 2))}>
              Thanks Priya! A team member will confirm Friday's time within the hour.
              <span className="wa-tick block text-right text-[9px]">6:02 pm ✓✓</span>
            </p>
            <p className={cx('wa-note self-center rounded-[7px] px-2 py-0.5 text-[10px]', show(step >= 2))}>Saved reply used · Greeting</p>
            <p className={cx('max-w-[80%] self-start rounded-[9px] rounded-tl-[2px] bg-page px-2.5 py-1.5', show(step >= 3))}>
              Great, morning is best.
              <span className="block text-right text-[9px] text-text-2">6:03 pm</span>
            </p>
          </div>
          <div className="flex items-center gap-2 p-2">
            <span className="flex-1 rounded-pill bg-page px-3 py-2 text-[11px] text-text-2">Message</span>
            <span className="wa-send grid size-8 place-items-center rounded-pill text-white">
              <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
            </span>
          </div>
        </div>
      </div>

      {/* Phones: the lead card overlaps the phone's lower right, so the picture stays short enough to read. */}
      <div className={cx('flex flex-col gap-2.5', phone ? 'absolute right-0 bottom-0 w-[250px]' : 'w-[300px]', show(step >= 4))}>
        <div className={cx(card, 'p-3.5')}>
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-[14px] font-semibold"><BrandIcon name="whatsapp" className="size-4" /> Priya Nair</span>
            <span className="rounded-pill bg-blue-tint px-2 py-0.5 text-[11px] font-semibold text-blue-ink">New lead</span>
          </div>
          <div className="mt-3 grid grid-cols-4 gap-1">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className={cx('h-1 rounded-pill transition-colors duration-700', i === 0 && step >= 5 ? 'bg-booked-ink' : 'bg-line-2')} />
            ))}
          </div>
          <dl className="mt-3 grid grid-cols-3 gap-1.5 text-[11px]">
            {[['Owner', 'Sam'], ['Due', 'Today 7 pm'], ['Request', '2 rooms, Fri']].map(([k, v]) => (
              <div key={k} className="rounded-[9px] bg-soft p-2">
                <dt className="text-text-2">{k}</dt>
                <dd className="mt-0.5 font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
        {!phone && (
          <div className={cx(card, 'p-3.5 text-[12px]')}>
            <p className="mb-1.5 font-semibold">Saved replies</p>
            {[['Greeting', 'Used'], ['Away message', 'Ready'], ['Price request', 'Ready']].map(([k, v]) => (
              <p key={k} className="flex justify-between border-t-[0.5px] border-line-3 py-1.5">
                <span>{k}</span>
                <span className={v === 'Used' ? 'text-booked-ink' : 'text-text-2'}>{v}</span>
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/* ---------- 2. AI Receptionist: an incoming call, its live transcript, the saved request ---------- */

const TRANSCRIPT = [
  ['Assistant', 'Thanks for calling Northside Plumbing. How can I help today?'],
  ['Omar', 'I’d like someone to look at a leak, ideally Tuesday afternoon.'],
  ['Assistant', 'Tuesday at 3 pm works for a request. The team will confirm the time with you today.'],
]

function ReceptionistStory({ phone }) {
  const ref = useRef(null)
  const { step } = useLoop(ref, 4, 1500)
  return (
    <div ref={ref} className={cx('call-panel grid gap-4 rounded-[24px] p-4 text-white scene-shadow', phone ? 'grid-cols-1' : 'grid-cols-[200px_minmax(0,1fr)]')}>
      <div className={cx('call-bg flex flex-col items-center gap-2 rounded-[26px] text-center', phone ? 'px-4 py-4' : 'px-3 py-6')}>
        <p className="text-[11px] opacity-70">Incoming call · business line</p>
        <span className={cx('rounded-pill', step < 1 && 'call-ring')}>
          <Avatar name="Omar Haddad" className="size-16 text-[22px]" />
        </span>
        <p className="mt-1 text-[16px] font-semibold">Omar Haddad</p>
        <p className="text-[11px] opacity-70">{step < 1 ? 'Ringing…' : '01:24 · AI receptionist answering'}</p>
        <div aria-hidden="true" className="mt-2 flex h-10 items-center gap-[3px]">
          {Array.from({ length: 14 }, (_, i) => (
            <span
              key={i}
              className={cx('scene-wave w-[3px] rounded-pill', step >= 1 ? (i % 3 === 1 ? 'bg-purple' : 'bg-blue') : 'bg-white/20')}
              style={{ height: `${14 + ((i * 7) % 26)}px`, animationDelay: `${(i % 7) * -0.16}s` }}
            />
          ))}
        </div>
        {!phone && (
          <div className="mt-auto flex gap-3 pt-3">
            <span className="grid size-10 place-items-center rounded-pill bg-white/12"><UiIcon name="phone" className="size-4" /></span>
            <span className="call-hang grid size-10 place-items-center rounded-pill"><UiIcon name="phone" className="size-4 rotate-[135deg]" /></span>
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-2 text-[12.5px]">
        <p className="text-[10px] font-semibold tracking-wide opacity-60">LIVE TRANSCRIPT</p>
        {TRANSCRIPT.map(([who, line], i) => (
          <p key={line} className={cx('rounded-[12px] bg-white/8 px-3 py-2', show(step >= i + 1))}>
            <strong className={who === 'Assistant' ? 'text-purple' : 'text-blue-tint'}>{who}</strong> · {line}
          </p>
        ))}
        <div className={cx('mt-auto flex items-center gap-2.5 rounded-[14px] bg-page px-3 py-2.5 text-text-strong', show(step >= 4))}>
          <span className="grid size-8 place-items-center rounded-pill bg-mint text-booked-ink">
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold">Request saved for the team</span>
            <span className="block truncate text-[11px] text-text-2">Omar Haddad · Tue 3 pm, to confirm</span>
          </span>
          <span className="rounded-pill bg-blue-tint px-2 py-0.5 text-[11px] font-semibold text-blue-ink">Lead</span>
        </div>
      </div>
    </div>
  )
}

/* ---------- 3. Website Lead Desk: a clinic's website with the chat widget (kept close to before) ---------- */

function WebsiteStory({ phone }) {
  const ref = useRef(null)
  const { step } = useLoop(ref, 5, 1300)
  return (
    <div ref={ref} className={cx(card, 'overflow-hidden')}>
      <div className="flex items-center gap-1.5 border-b-[0.5px] border-line-3 px-3 py-2">
        {['win-dot-close', 'win-dot-min', 'win-dot-max'].map((c) => (
          <span key={c} className={cx('size-2 rounded-pill', c)} />
        ))}
        <span className="ml-3 flex flex-1 items-center gap-1.5 rounded-pill bg-soft px-3 py-1 text-[10.5px] text-text-2">
          <UiIcon name="website" className="size-3" /> brightsmile.example/book
        </span>
      </div>
      <div className={cx('clinic-wash relative', phone ? 'h-[430px] p-4' : 'h-[380px] p-6')}>
        <p className="clinic-ink text-[11px] font-semibold">Bright Smile Dental · Calgary</p>
        <p className={cx('mt-2 font-bold leading-tight', phone ? 'text-[20px]' : 'max-w-[15rem] text-[24px]')}>Gentle care for the whole family.</p>
        <p className="mt-2 max-w-[14rem] text-[12px] text-text-2">New patients welcome. Early appointments, Monday to Saturday.</p>
        <span className="clinic-btn mt-3 inline-block rounded-pill px-3.5 py-1.5 text-[12px] font-semibold text-white">Book a visit</span>

        <div className={cx('absolute overflow-hidden rounded-[18px] border-[0.5px] border-line-3 bg-page scene-shadow', phone ? 'inset-x-3 bottom-3' : 'right-4 bottom-4 w-[300px]')}>
          <div className="flex items-center gap-2 bg-navy px-3 py-2 text-white">
            <span className="grid size-6 place-items-center rounded-pill bg-blue"><UiIcon name="chat" className="size-3.5" /></span>
            <span>
              <span className="block text-[12px] font-semibold">Bright Smile assistant</span>
              <span className="block text-[9.5px] opacity-70">Answers from the clinic’s approved info</span>
            </span>
          </div>
          <div className="flex flex-col gap-1.5 p-2.5 text-[11.5px]">
            <p className={cx('max-w-[82%] self-end rounded-[12px] rounded-br-[3px] bg-navy px-2.5 py-1.5 text-white', show(step >= 1))}>Do you take new patients on Saturdays?</p>
            <p className={cx('max-w-[86%] self-start rounded-[12px] rounded-bl-[3px] bg-soft px-2.5 py-1.5', show(step >= 2))}>Yes, Saturdays 8 am to noon. Would you like to request a visit?</p>
            <p className={cx('max-w-[82%] self-end rounded-[12px] rounded-br-[3px] bg-navy px-2.5 py-1.5 text-white', show(step >= 3))}>Yes please, Dana Lee.</p>
            <div className={cx('rounded-[12px] border-[0.5px] border-line-3 p-2.5', show(step >= 4))}>
              <p className="text-[12px] font-semibold">Request ready to send</p>
              <p className="mt-0.5 text-[11px] text-text-2">Dana Lee · Saturday morning · new patient</p>
              <p className="mt-2 flex items-center gap-1.5">
                <span className="rounded-pill bg-blue px-2.5 py-1 text-[11px] font-semibold text-white">{step >= 5 ? 'Sent ✓' : 'Send to the clinic'}</span>
                <span className="rounded-pill border-[0.5px] border-line-3 px-2.5 py-1 text-[11px]">Edit</span>
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/* ---------- 4. Unified Lead Desk: three channels pour into one pipeline ---------- */

const CHANNEL = {
  Phone: <UiIcon name="phone" className="size-3 text-purple" />,
  Website: <UiIcon name="website" className="size-3 text-blue-ink" />,
  WhatsApp: <BrandIcon name="whatsapp" className="size-3" />,
}

function Lead({ name, channel, line, foot, tone = 'text-text-2', moving }) {
  return (
    <div className={cx('rounded-[11px] border-[0.5px] bg-page p-2.5', moving ? 'scene-move border-blue shadow-[0_12px_26px_-16px_rgb(38_109_240/0.7)]' : 'border-line-3')}>
      <p className="flex items-center gap-1.5 text-[12px] font-semibold"><Avatar name={name} className="size-4" /> {name}</p>
      <p className="mt-1 flex items-center gap-1 text-[11px] text-text-2">{CHANNEL[channel]} {channel} · {line}</p>
      <p className={cx('mt-1.5 text-[10.5px]', tone)}>{foot}</p>
    </div>
  )
}

function UnifiedStory({ phone }) {
  const ref = useRef(null)
  const { step } = useLoop(ref, 5, 1100)
  const moved = step >= 4
  const cols = [
    {
      title: 'New',
      items: [
        step >= 1 && <Lead key="g" name="Grace Kim" channel="Website" line="Pricing" foot="Due today 4 pm" tone="text-blue-ink" />,
        step >= 2 && <Lead key="n" name="Noah Patel" channel="WhatsApp" line="Opening hours" foot="Overdue" tone={step >= 5 ? 'font-semibold text-danger' : 'text-danger'} />,
        step >= 3 && <Lead key="o" name="Omar Haddad" channel="Phone" line="Quote callback" foot="Due 5:30 pm" tone="text-blue-ink" />,
        !moved && <Lead key="m" name="Maya Chen" channel="Website" line="Saturday visit" foot="Unassigned" />,
      ],
    },
    {
      title: 'In progress',
      items: [
        moved && <Lead key="m2" name="Maya Chen" channel="Website" line="Saturday visit" foot="Owner Jordan · just now" moving />,
        <Lead key="p" name="Priya Nair" channel="WhatsApp" line="Two rooms" foot="Owner Sam" />,
      ],
    },
    {
      title: 'Booked',
      items: [<Lead key="l" name="Lucas Martin" channel="Website" line="Thu 10:30" foot="Confirmed by Alex" tone="text-booked-ink" />],
    },
  ]
  const shown = phone ? cols.slice(0, 2) : cols
  return (
    <div ref={ref} className={cx(card, 'p-3.5')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[14px] font-semibold">Leads · this week</p>
        <p className="flex gap-1.5 text-[11px]">
          {[['Phone', 7], ['Website', 9 + (step >= 1)], ['WhatsApp', 5 + (step >= 2)]].map(([c, n]) => (
            <span key={c} className="inline-flex items-center gap-1 rounded-pill border-[0.5px] border-line-3 px-2 py-0.5">{CHANNEL[c]} {c} {n}</span>
          ))}
        </p>
      </div>
      <div className={cx('mt-3 grid gap-2.5', phone ? 'grid-cols-2' : 'grid-cols-3')}>
        {shown.map((c) => (
          <div key={c.title} className="flex min-h-[300px] flex-col gap-2 rounded-[13px] bg-soft p-2">
            <p className="flex justify-between px-0.5 text-[12px] font-semibold">
              {c.title} <span className="text-text-2">{c.items.filter(Boolean).length}</span>
            </p>
            {c.items.filter(Boolean).map((el) => (
              <div key={el.key} className="agent-in">{el}</div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

/* ---------- 5. Booking Assistant: a request becomes a held slot, then staff confirm it ---------- */

const WEEK = ['Mon 11', 'Tue 12', 'Wed 13', 'Thu 14', 'Fri 15']
const VISITS = { 0: [0, 'Cleaning · R. Shah'], 1: [2, 'Check-up · E. Moreau'], 3: [0, 'Whitening · M. Chen'], 4: [3, 'Cleaning · L. Martin'] }

function BookingStory({ phone }) {
  const ref = useRef(null)
  const { step } = useLoop(ref, 4, 1400)
  const confirmed = step >= 4
  const held = step >= 1 && (
    <div className={cx('agent-in rounded-[9px] border-2 p-1.5 text-[10.5px]', confirmed ? 'border-booked-ink bg-mint text-booked-ink' : 'border-dashed border-blue bg-blue-tint/50')}>
      <strong className="block">{confirmed ? 'Confirmed · Dana Lee' : 'Held · Dana Lee'}</strong>
      New patient · 10:00
      {!confirmed && <span className="block text-blue-ink">Waiting for staff</span>}
    </div>
  )
  return (
    <div ref={ref} className="flex flex-col gap-3">
      <div className={cx(card, 'p-3.5')}>
        <div className="flex items-center justify-between">
          <p className="text-[14px] font-semibold">Bright Smile Dental · {phone ? 'Wed 13' : 'Week of Jan 11'}</p>
          <p className="flex gap-1 text-[11px]">
            <span className={cx('rounded-pill px-2 py-0.5', phone ? 'bg-navy text-white' : 'border-[0.5px] border-line-3')}>Day</span>
            <span className={cx('rounded-pill px-2 py-0.5', phone ? 'border-[0.5px] border-line-3' : 'bg-navy text-white')}>Week</span>
          </p>
        </div>
        {phone ? (
          <div className="mt-3 flex flex-col gap-1.5 text-[11px]">
            {['9:00', '10:00', '11:00', '12:00'].map((t, i) => (
              <div key={t} className="grid grid-cols-[44px_minmax(0,1fr)] items-start gap-2 border-t-[0.5px] border-line-3 pt-1.5">
                <span className="text-text-2">{t}</span>
                {i === 1 ? held || <span className="h-8" /> : i === 3 ? <span className="rounded-[9px] bg-blue-tint p-1.5 text-blue-ink">Check-up · A. Kaur</span> : <span className="h-8" />}
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-3 grid grid-cols-[40px_repeat(5,minmax(0,1fr))] text-[10.5px]">
            <div className="flex flex-col text-text-2">
              <span className="h-7" />
              {['9:00', '10:00', '11:00', '12:00'].map((t) => (
                <span key={t} className="h-[62px] pt-0.5">{t}</span>
              ))}
            </div>
            {WEEK.map((d, col) => (
              <div key={d} className={cx('border-l-[0.5px] border-line-3 px-1', col === 2 && 'bg-blue-tint/20')}>
                <p className={cx('h-7 text-center leading-7 font-semibold', col === 2 && 'text-blue')}>{d}</p>
                {[0, 1, 2, 3].map((row) => (
                  <div key={row} className="h-[62px] border-t-[0.5px] border-line-3 pt-1">
                    {col === 2 && row === 1 ? held : VISITS[col]?.[0] === row && <span className="block rounded-[9px] bg-blue-tint p-1.5 text-blue-ink">{VISITS[col][1]}</span>}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
      <div className={cx('grid gap-2.5', phone ? 'grid-cols-1' : 'grid-cols-2', show(step >= 2))}>
        <div className={cx(card, 'p-3 text-[12px]')}>
          <p className="font-semibold">Request from the website chat</p>
          <p className="mt-1 text-text-2">“Any time Wednesday morning works.” Dana Lee</p>
        </div>
        <div className={cx(card, 'flex items-center gap-2.5 p-3 text-[12px]', show(step >= 3))}>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{confirmed ? 'Approved: Wed 10:00' : 'Approve Wed 10:00?'}</span>
            <span className="block text-text-2">Dana gets a confirmation</span>
          </span>
          <span className={cx('rounded-pill px-3 py-1 font-semibold text-white', confirmed ? 'bg-booked-ink/70' : 'bg-booked-ink')}>{confirmed ? 'Done' : 'Approve'}</span>
        </div>
      </div>
    </div>
  )
}

/* ---------- 6. Review Assistant: a public review, a drafted reply, staff approve ---------- */

const DRAFT = 'Thank you, Ella! We’re glad Noah could get there first thing and that everything was left tidy. Burst pipes are stressful; we’re always a call away.'

function ReviewStory({ phone }) {
  const ref = useRef(null)
  const { step } = useLoop(ref, 7, 700)
  const words = DRAFT.split(' ')
  const typed = step >= 6 ? DRAFT : words.slice(0, Math.max(0, step - 2) * Math.ceil(words.length / 4)).join(' ')
  return (
    <div ref={ref} className="flex flex-col gap-3">
      <p className="flex items-center justify-between px-1 text-[12px] text-text-2">
        <span className="flex items-center gap-1.5 font-semibold text-text-strong"><BrandIcon name="google" className="size-3.5" /> Northside Plumbing · Google reviews</span>
        {!phone && <span>4.8 average · 212 reviews</span>}
      </p>
      <div className={cx(card, 'p-4')}>
        <div className="flex items-center gap-2.5">
          <Avatar name="Ella Moreau" className="size-9" />
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold">Ella Moreau</span>
            <span className="block text-[11px] text-text-2">Local Guide · 2 hours ago</span>
          </span>
          <span className="flex text-[17px]" aria-hidden="true">
            {[1, 2, 3, 4, 5].map((n) => (
              <span key={n} className={cx('transition-colors duration-300', step >= 1 && n <= step + 3 ? 'star-on' : 'text-line-3')}>★</span>
            ))}
          </span>
        </div>
        <p className="mt-2.5 text-[13px] leading-relaxed">Called on a Sunday night with a burst pipe. The assistant took my details in a minute and Noah was here first thing Monday. Fixed fast and left everything clean.</p>
      </div>
      <div className={cx('review-draft rounded-[16px] border-2 bg-page p-4', phone ? '' : 'ml-8', show(step >= 3))}>
        <p className="flex items-center justify-between text-[11px] font-semibold">
          <span className="text-text-2">Draft reply from Northside Plumbing</span>
          <span className="review-pill rounded-pill px-2 py-0.5">Needs approval</span>
        </p>
        <p className="mt-2 min-h-[3.6em] text-[13px] leading-relaxed">
          {typed}
          {step < 6 && <span className="agent-caret ml-0.5 inline-block h-3.5 w-0.5 bg-text-strong align-[-2px]" />}
        </p>
      </div>
      <p className={cx('flex flex-wrap items-center gap-2 text-[12px]', phone ? '' : 'ml-8', show(step >= 6))}>
        <span className={cx('rounded-pill px-3.5 py-1.5 font-semibold text-white', step >= 7 ? 'bg-booked-ink' : 'bg-navy')}>{step >= 7 ? 'Posted ✓' : 'Approve and post'}</span>
        <span className="rounded-pill border-[0.5px] border-line-3 bg-page px-3.5 py-1.5">Edit</span>
        <span className="text-text-2">Nothing is posted until staff approve.</span>
      </p>
    </div>
  )
}

/* ---------- 7. Reply Studio: an inbox, the message, a suggested reply with a tone switch ---------- */

const INBOX = [
  ['Lina Morales', 'instagram', 'Instagram DM', 'Are you open on weekdays after work?', '6:10 pm'],
  ['Marco Diaz', 'mail', 'Email', 'Question about a Saturday class', '5:42 pm'],
  ['Nina Roy', 'instagram', 'Instagram DM', 'Do you have a student rate?', '4:15 pm'],
  ['Tom Becker', 'mail', 'Email', 'Gift card for my sister', 'Yesterday'],
]
const REPLIES = {
  Friendly: 'Hi Lina! Yes, we’re open until 9 pm Monday to Friday, so after work is perfect. Want me to save you a spot this week?',
  Short: 'Hi Lina! Yes, open until 9 pm on weekdays. Shall I save you a spot?',
}

function ReplyStory({ phone }) {
  const ref = useRef(null)
  const { step } = useLoop(ref, 5, 1300)
  const tone = step >= 5 ? 'Short' : 'Friendly'
  return (
    <div ref={ref} className={cx(card, 'grid overflow-hidden', phone ? 'grid-cols-1' : 'grid-cols-[200px_minmax(0,1fr)]')}>
      {!phone && (
        <div className="border-r-[0.5px] border-line-3">
          <p className="border-b-[0.5px] border-line-3 px-3 py-2.5 text-[12.5px] font-semibold">Inbox · 6 need a reply</p>
          {INBOX.map(([name, icon, via, line, time], i) => (
            <div key={name} className={cx('border-b-[0.5px] border-line-3 px-3 py-2 text-[11px] transition-colors duration-500', i === 0 && step >= 1 && 'ig-soft')}>
              <p className="flex justify-between"><strong>{name}</strong><span className="text-text-2">{time}</span></p>
              <p className="mt-0.5 flex items-center gap-1 text-[10.5px] text-text-2">
                {icon === 'instagram' ? <BrandIcon name="instagram" className="size-3" /> : <UiIcon name="mail" className="size-3" />} {via}
              </p>
              <p className="mt-0.5 truncate text-text-2">{line}</p>
            </div>
          ))}
        </div>
      )}
      <div className={cx('flex min-h-[360px] flex-col gap-2.5 p-3.5', show(phone || step >= 2))}>
        <div className="flex items-center gap-2">
          <Avatar name="Lina Morales" className="size-8" />
          <span>
            <span className="block text-[13px] font-semibold">Lina Morales</span>
            <span className="flex items-center gap-1 text-[10.5px] text-text-2"><BrandIcon name="instagram" className="size-3" /> via Instagram</span>
          </span>
        </div>
        <p className="max-w-[90%] rounded-[12px] bg-soft px-3 py-2 text-[12.5px]">Hi! Are you open on weekdays after work? I finish at 6 and live nearby.</p>
        <div className={cx('mt-auto rounded-[14px] border-[0.5px] border-line-3 p-3', show(step >= 3))}>
          <p className="flex items-center justify-between text-[10.5px]">
            <span className="ig-ink font-semibold">Suggested reply</span>
            <span className="flex gap-1">
              {['Friendly', 'Short', 'Formal'].map((t) => (
                <span key={t} className={cx('rounded-pill px-2 py-0.5 transition-colors duration-300', t === tone ? 'bg-navy text-white' : 'border-[0.5px] border-line-3')}>{t}</span>
              ))}
            </span>
          </p>
          <p key={tone} className="agent-in mt-2 text-[12.5px] leading-relaxed">{REPLIES[tone]}</p>
          <p className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="ig-btn rounded-pill px-3 py-1 font-semibold text-white">Send reply</span>
            <span className="rounded-pill border-[0.5px] border-line-3 px-3 py-1">Edit</span>
            <span className="text-text-2">Draft 38 of 100 this month</span>
          </p>
        </div>
      </div>
    </div>
  )
}

/* ---------- 8. Content Studio: a post is composed, then dropped into the calendar ---------- */

const DAYS = [['Mon 2'], ['Tue 3', 'Tips carousel'], ['Wed 4'], ['Thu 5'], ['Fri 6', 'Team photo'], ['Sat 7'], ['Sun 8']]

function ContentStory({ phone }) {
  const ref = useRef(null)
  const { step } = useLoop(ref, 4, 1300)
  const days = phone ? DAYS.slice(0, 5) : DAYS
  return (
    <div ref={ref} className={cx(card, 'flex flex-col gap-3.5 p-3.5')}>
      <div className={cx('grid gap-1.5 text-[10.5px]', phone ? 'grid-cols-5' : 'grid-cols-7')}>
        {days.map(([d, post]) => (
          <div key={d} className="min-h-[64px] rounded-[10px] border-[0.5px] border-line-3 p-1.5">
            <p className="text-text-2">{d}</p>
            {post && <p className="studio-soft studio-ink mt-1 truncate rounded-[6px] px-1.5 py-0.5">{post}</p>}
            {d === 'Wed 4' && step >= 4 && <p className="studio-btn scene-move mt-1 truncate rounded-[6px] px-1.5 py-0.5 text-white">Spring checklist</p>}
          </div>
        ))}
      </div>
      <div className={cx('grid gap-3.5', phone ? 'grid-cols-[150px_minmax(0,1fr)] gap-2.5' : 'grid-cols-[230px_minmax(0,1fr)]')}>
        <div className={cx('overflow-hidden rounded-[14px] border-[0.5px] border-line-3 transition-opacity duration-500', step >= 4 ? 'opacity-50' : 'opacity-100')}>
          <div className="flex items-center gap-1.5 px-2.5 py-2">
            <BrandIcon name="instagram" className="size-3.5" />
            <span className="text-[11.5px] font-semibold">maplegroverealty</span>
          </div>
          <div className={cx('studio-post flex aspect-square flex-col justify-center gap-1.5', phone ? 'p-2.5' : 'p-4')}>
            <p className="text-[10px] font-semibold tracking-wide text-booked-ink">SPRING CHECKLIST</p>
            <p className={cx('leading-tight font-bold', phone ? 'text-[14px]' : 'text-[19px]', show(step >= 1))}>5 things to check before you list your home</p>
          </div>
          <p className="px-2.5 py-1.5 text-[10.5px] text-text-2">1 of 5 · carousel</p>
        </div>
        <div className="flex flex-col gap-2">
          <p className="text-[10px] font-semibold tracking-wide text-text-2">CAPTION DRAFT</p>
          <p className={cx('rounded-[12px] border-[0.5px] border-line-3 p-2.5 text-[12px] leading-relaxed', show(step >= 2))}>
            Thinking of selling this spring? Swipe through our five-minute checklist, from curb appeal to the paperwork people forget.
          </p>
          <p className={cx('flex flex-wrap gap-1 text-[10.5px]', show(step >= 2))}>
            {['#springmarket', '#torontohomes', '#listingtips'].map((t) => (
              <span key={t} className="studio-soft studio-ink rounded-pill px-2 py-0.5">{t}</span>
            ))}
          </p>
          <p className={cx('mt-auto flex flex-wrap items-center gap-1.5 text-[11px]', show(step >= 3))}>
            <span className="studio-btn rounded-pill px-3 py-1 font-semibold text-white">{step >= 4 ? 'Scheduled ✓' : 'Schedule for Wed 4'}</span>
            <span className="rounded-pill border-[0.5px] border-line-3 px-3 py-1">Edit</span>
            {!phone && <span className="text-text-2">Staff review before posting</span>}
          </p>
        </div>
      </div>
    </div>
  )
}

const STORIES = {
  whatsapp_lead_desk_care: WhatsAppStory,
  ai_receptionist: ReceptionistStory,
  website_lead_desk: WebsiteStory,
  phone_web_lead_desk: UnifiedStory,
  booking_assist: BookingStory,
  review_reply_desk: ReviewStory,
  reply_studio: ReplyStory,
  content_studio: ContentStory,
}
