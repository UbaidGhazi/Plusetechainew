import { useEffect, useRef, useState } from 'react'
import { planByCode } from '@pulse/shared'
import { cx } from '../../lib/cx.js'
import { HOW } from './content.js'
import { Reveal } from './Reveal.jsx'

// "How it works": one sample request moving through the agents. The step list on the left (a row
// of numbered steps on phones) advances by itself while the section is on screen; each step's bar
// fills, then the next starts. Visitors can pick a step or pause. With reduced motion nothing
// advances by itself. The stage on the right is an illustration of the step (sample data), so it is
// hidden from screen readers: the step titles and texts carry the meaning.

const STEP_MS = 5200

const prefersReduced = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)

const ICONS = {
  ai_receptionist: <path d="M6.5 4h3l1.5 4-2 1.2a10 10 0 0 0 5.8 5.8L16 13l4 1.5v3A2.5 2.5 0 0 1 17.5 20 14 14 0 0 1 4 6.5 2.5 2.5 0 0 1 6.5 4z" />,
  website_lead_desk: <path d="M4 5h16v11H9l-5 4V5z" />,
  whatsapp_lead_desk_care: <><path d="M4 20l1.3-3.8A8 8 0 1 1 8 19z" /><path d="M9 10.5c.5 2 2 3.5 4.5 4.5" /></>,
  phone_web_lead_desk: <><path d="M4 13l2.5-7h11L20 13v5H4z" /><path d="M4 13h5l1 2h4l1-2h5" /></>,
  booking_assist: <><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></>,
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
    { code: 'ai_receptionist', channel: 'Phone', who: 'Dana Lee', text: 'Hi, can I book a cleaning next week?', live: true },
    { code: 'website_lead_desk', channel: 'Website chat', who: 'Visitor', text: 'Do you see new patients?' },
    { code: 'whatsapp_lead_desk_care', channel: 'WhatsApp', who: 'Noah Patel', text: 'Are you open on Saturday?' },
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
    { name: 'Dana Lee', channel: 'Phone', request: 'Cleaning next week', owner: 'Front desk', due: 'Tomorrow 9:00', fresh: true },
    { name: 'Omar Haddad', channel: 'Phone', request: 'Callback after 5 pm', owner: 'Sam', due: 'Today 5:30 pm' },
    { name: 'Priya Nair', channel: 'WhatsApp', request: 'Quote for two rooms', owner: 'Front desk', due: 'Today 6:00 pm' },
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
            <span className="grid size-8 shrink-0 place-items-center rounded-pill bg-soft-2 text-xs font-semibold text-text-strong">{r.name.split(' ').map((w) => w[0]).join('')}</span>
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

const SCENES = { in: SceneIn, answer: SceneAnswer, route: SceneRoute, approve: SceneApprove, schedule: SceneSchedule }

export function HowItWorks() {
  const ref = useRef(null)
  const steps = HOW.steps
  const [reduced] = useState(prefersReduced)
  const [active, setActive] = useState(0)
  const [playing, setPlaying] = useState(!reduced)
  const [visible, setVisible] = useState(false)

  // Advance only while the section is on screen.
  useEffect(() => {
    if (!('IntersectionObserver' in window)) return
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.25 })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [])

  const running = playing && visible && !reduced
  const next = () => setActive((a) => (a + 1) % steps.length)
  const step = steps[active]
  const Scene = SCENES[step.key]

  return (
    <section ref={ref} id="how" aria-labelledby="how-title" className="relative scroll-mt-16 bg-page">
      <div className="mx-auto max-w-7xl border-x-[0.5px] border-line-2 px-6 py-20 md:px-16 md:py-28">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <Reveal as="p">
              <span className="inline-block rounded-control bg-blue-tint px-2.5 py-1 text-sm font-medium text-blue-ink">{HOW.tag}</span>
            </Reveal>
            <Reveal as="h2" index={1} id="how-title" className="mt-6 max-w-2xl text-[1.75rem] leading-[1.15] font-semibold tracking-[-0.03em] text-balance sm:text-4xl md:mt-8 md:text-[2.75rem] md:leading-[1.1] lg:text-5xl">
              {HOW.headline} <span className="text-text-2">{HOW.sub}</span>
            </Reveal>
          </div>
          {!reduced && (
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              className="a-colors inline-flex min-h-11 shrink-0 items-center gap-2 self-start rounded-pill border-[0.5px] border-line-4 px-4 text-sm font-medium text-text-strong hover:bg-soft-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue lg:self-auto"
            >
              <svg viewBox="0 0 24 24" className="size-4" fill="currentColor" aria-hidden="true">
                {playing ? <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /> : <path d="M8 5l11 7-11 7z" />}
              </svg>
              {playing ? HOW.pause : HOW.play}
            </button>
          )}
        </div>

        <div className="mt-10 grid gap-6 md:mt-14 lg:grid-cols-[minmax(0,23rem)_minmax(0,1fr)] lg:gap-12">
          <div>
            <ol className="grid grid-cols-5 gap-2 lg:grid-cols-1 lg:gap-0">
              {steps.map((s, i) => {
                const on = i === active
                const done = i < active
                return (
                  <li key={s.key} className={cx('relative lg:border-b lg:border-line-1 lg:py-4', on && 'lg:pb-5')}>
                    <h3>
                      <button
                        type="button"
                        onClick={() => setActive(i)}
                        aria-current={on ? 'step' : undefined}
                        className="a-colors group flex min-h-11 w-full items-center justify-center gap-3 rounded-control text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue lg:justify-start"
                      >
                        <span
                          className={cx(
                            'grid size-9 shrink-0 place-items-center rounded-pill border-[0.5px] font-mono text-sm font-semibold transition-colors motion-reduce:transition-none',
                            on ? 'border-blue bg-blue text-white' : done ? 'border-blue-tint bg-blue-tint text-blue-ink' : 'border-line-4 bg-page text-text-2 group-hover:text-text-strong',
                          )}
                        >
                          {done ? <Check /> : i + 1}
                        </span>
                        <span className={cx('max-lg:sr-only text-[1.0625rem] font-semibold tracking-[-0.01em] transition-colors motion-reduce:transition-none', on ? 'text-text-strong' : 'text-text-2 group-hover:text-text-strong')}>
                          {s.title}
                        </span>
                      </button>
                    </h3>
                    <div className={cx('lg:pl-12', on ? 'max-lg:sr-only' : 'sr-only')}>
                      <p className="mt-1 text-[0.9375rem] leading-relaxed text-text-2">{s.text}</p>
                      <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Agents in this step">
                        {s.agents.map((code) => (
                          <li key={code} className="inline-flex items-center gap-1.5 rounded-pill border-[0.5px] border-line-2 bg-page py-1 pr-2.5 pl-1 text-xs font-medium text-text-strong">
                            <span className={cx('how-agent grid size-5 place-items-center rounded-pill', `how-agent-${code}`)}>
                              <AgentIcon code={code} className="size-3" />
                            </span>
                            {planByCode(code)?.name}
                          </li>
                        ))}
                      </ul>
                    </div>
                    {/* Progress: done steps full, the active one fills while playing. */}
                    <span aria-hidden="true" className="mt-2 block h-0.5 overflow-hidden rounded-pill bg-line-2 lg:absolute lg:inset-x-0 lg:-bottom-px lg:mt-0 lg:rounded-none lg:bg-transparent">
                      {done && <span className="block h-full w-full bg-blue/40 lg:hidden" />}
                      {on && (
                        <span
                          key={active}
                          className="how-fill block h-full w-full bg-blue"
                          data-run={running ? 'true' : 'false'}
                          data-still={reduced ? 'true' : 'false'}
                          style={{ '--how-ms': `${STEP_MS}ms` }}
                          onAnimationEnd={next}
                        />
                      )}
                    </span>
                  </li>
                )
              })}
            </ol>

            {/* Phones and tablets: the active step's words under the numbers. */}
            <div aria-hidden="true" className="mt-5 lg:hidden">
              <p className="text-sm font-medium text-blue-ink">
                Step {active + 1} of {steps.length}
              </p>
              <p className="mt-1 text-xl font-semibold tracking-[-0.01em] text-text-strong">{step.title}</p>
              <p className="mt-1.5 text-[0.9375rem] leading-relaxed text-text-2">{step.text}</p>
              <p className="mt-3 flex flex-wrap gap-1.5">
                {step.agents.map((code) => (
                  <span key={code} className="inline-flex items-center gap-1.5 rounded-pill border-[0.5px] border-line-2 bg-page py-1 pr-2.5 pl-1 text-xs font-medium text-text-strong">
                    <span className={cx('how-agent grid size-5 place-items-center rounded-pill', `how-agent-${code}`)}>
                      <AgentIcon code={code} className="size-3" />
                    </span>
                    {planByCode(code)?.name}
                  </span>
                ))}
              </p>
            </div>
          </div>

          {/* The stage: an illustration of the active step, with sample data. */}
          <div aria-hidden="true" className="how-stage relative overflow-hidden rounded-[24px] border-[0.5px] border-line-2 bg-soft">
            <span className="absolute top-3 right-3 z-10 rounded-pill bg-page px-2 py-0.5 text-[0.6875rem] text-text-2 lg:hidden">Sample</span>
            <div className="hidden items-center gap-3 border-b-[0.5px] border-line-2 bg-page/70 px-4 py-3 sm:px-5 lg:flex">
              <div className="flex flex-1 items-center">
                {steps.map((s, i) => (
                  <span key={s.key} className="flex flex-1 items-center last:flex-none">
                    <span className={cx('grid size-6 shrink-0 place-items-center rounded-pill text-[0.625rem] font-semibold', i < active ? 'bg-blue text-white' : i === active ? 'how-node bg-page text-blue-ink ring-2 ring-blue' : 'bg-line-2 text-text-2')}>
                      {i < active ? <Check className="size-3" /> : i + 1}
                    </span>
                    {i < steps.length - 1 && (
                      <span className="mx-1 h-0.5 flex-1 overflow-hidden rounded-pill bg-line-2">
                        <span className={cx('how-link block h-full bg-blue', i < active ? 'w-full' : 'w-0')} />
                      </span>
                    )}
                  </span>
                ))}
              </div>
              <span className="shrink-0 rounded-pill bg-soft-2 px-2 py-0.5 text-[0.6875rem] text-text-2">Sample</span>
            </div>
            <div className="promise-dots flex min-h-[25rem] items-center justify-center px-4 py-8 sm:min-h-[27rem] sm:px-10">
              <div key={active} className="how-scene w-full max-w-sm xl:max-w-md">
                <Scene />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
