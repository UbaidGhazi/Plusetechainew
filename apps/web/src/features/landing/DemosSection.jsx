import { SOLUTIONS, planByCode } from '@pulse/shared'
import { buttonClasses } from '../../components/ui/buttonStyles.js'
import { DEMOS } from './content.js'
import { PlanStatus } from './PlanStatus.jsx'

// "Try the demos" (/demos): one card per working demo (/solutions/<slug>/demo), with sample data.
// In the site theme (17 Dec 2026): cream page with sky blue and peach light, glass cards, each with
// a small sample of what the demo shows (decoration only), then the words and a royal blue button.

const ICON = {
  'ai-receptionist': 'M4 2.5h2l1 3-1.5 1a7 7 0 0 0 4 4l1-1.5 3 1v2a1.5 1.5 0 0 1-1.5 1.5A10 10 0 0 1 2.5 4 1.5 1.5 0 0 1 4 2.5z',
  'website-lead-desk': 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM2 8h12M8 2c2 2 2 10 0 12M8 2c-2 2-2 10 0 12',
  'whatsapp-lead-desk': 'M3 13l.8-2.4A5.5 5.5 0 1 1 6 12.4zM6.3 6.6c.3 1.3 1.3 2.3 2.8 2.9',
}

function Icon({ slug }) {
  return (
    <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICON[slug]} />
    </svg>
  )
}

/** A small sample of each demo, decoration only. */
function Preview({ slug }) {
  if (slug === 'ai-receptionist') {
    return (
      <div className="biz-card w-full rounded-[14px] p-3.5">
        <p className="flex items-center justify-between text-xs text-text-2">
          <span>Incoming call · sample line</span>
          <span className="font-mono text-blue-ink">00:24</span>
        </p>
        <div className="mt-3 flex h-8 items-center justify-center gap-[3px]">
          {[10, 18, 26, 14, 30, 20, 12, 24, 32, 16, 22, 10, 28, 18, 12].map((h, i) => (
            <span key={i} className="w-[3px] rounded-pill bg-blue/70" style={{ height: `${h}px` }} />
          ))}
        </div>
        <p className="mt-3 rounded-[10px] bg-white/80 px-3 py-2 text-xs text-text-strong">Callback request saved for the front desk</p>
      </div>
    )
  }
  if (slug === 'website-lead-desk') {
    return (
      <div className="biz-card w-full space-y-2 rounded-[14px] p-3.5 text-xs">
        <p className="ml-auto w-fit max-w-[85%] rounded-[12px] rounded-br-[4px] bg-navy px-3 py-2 text-white">Do you take walk-ins today?</p>
        <p className="w-fit max-w-[85%] rounded-[12px] rounded-bl-[4px] bg-white/90 px-3 py-2 text-text-strong">Yes, until 5 pm. Can I take your name?</p>
        <p className="inline-flex items-center gap-1 rounded-pill bg-blue-tint px-2 py-0.5 text-[11px] text-blue-ink">From your approved answers</p>
      </div>
    )
  }
  return (
    <div className="biz-card w-full space-y-2 rounded-[14px] p-3.5 text-xs">
      <p className="flex items-center justify-between text-text-2">
        <span>WhatsApp · sample chat</span>
        <span className="rounded-pill bg-white/90 px-2 py-0.5 text-[11px] text-text-strong">New lead</span>
      </p>
      <p className="w-fit max-w-[85%] rounded-[12px] rounded-bl-[4px] bg-white/90 px-3 py-2 text-text-strong">Hi, can I book a cleaning for Saturday?</p>
      <p className="ml-auto w-fit max-w-[85%] rounded-[12px] rounded-br-[4px] bg-navy px-3 py-2 text-white">Thanks! We’ll confirm a time today.</p>
    </div>
  )
}

export function DemosSection({ level = 2 }) {
  const Heading = `h${level}`
  return (
    <section id="demos" aria-labelledby="demos-title" className="biz-bg relative scroll-mt-16 overflow-hidden">
      <div className="mx-auto max-w-7xl px-4 pt-16 pb-20 md:px-12 md:pt-24 md:pb-28">
        <div className="mx-auto max-w-3xl text-center">
          <span className="biz-tag inline-block rounded-pill px-3 py-1 text-sm font-semibold text-blue-ink">{DEMOS.tag}</span>
          <Heading id="demos-title" className="mt-5 text-[2rem] leading-[1.1] font-semibold tracking-[-0.035em] text-balance text-navy md:mt-6 md:text-[3.25rem]">
            {DEMOS.headline}
          </Heading>
          <p className="mt-3 text-base leading-[1.55] text-text-2 md:mt-4 md:text-xl">{DEMOS.sub}</p>
        </div>

        <ul className="mt-12 grid gap-5 md:mt-16 md:grid-cols-3">
          {SOLUTIONS.map((s) => {
            const plan = planByCode(s.planCode)
            return (
              <li key={s.slug} className="biz-glass flex flex-col overflow-hidden rounded-[24px]">
                <div aria-hidden="true" className="biz-summary flex min-h-48 items-center p-5 md:p-6">
                  <Preview slug={s.slug} />
                </div>
                <div className="flex flex-1 flex-col p-5 md:p-6">
                  <div className="flex items-center gap-2.5">
                    <span className="grid size-9 place-items-center rounded-[10px] bg-navy text-white">
                      <Icon slug={s.slug} />
                    </span>
                    <h3 className="text-lg font-semibold tracking-[-0.01em] text-navy">{plan.name}</h3>
                  </div>
                  <PlanStatus plan={plan} className="mt-3" />
                  <p className="mt-3 flex-1 text-sm leading-[1.55] text-text-2 md:text-[0.9375rem]">{DEMOS.items[s.slug]}</p>
                  <a
                    href={`/solutions/${s.slug}/demo`}
                    aria-label={`${DEMOS.cta}: ${plan.name}`}
                    className={buttonClasses({ variant: 'brand', className: 'mt-5 justify-center rounded-pill' })}
                  >
                    {DEMOS.cta}
                  </a>
                </div>
              </li>
            )
          })}
        </ul>

        <p className="mt-10 text-center text-sm text-text-2 md:mt-12">
          {DEMOS.sample}{' '}
          <a href="/demo" className="a-colors font-medium text-blue-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-blue">
            {DEMOS.request}
          </a>
        </p>
      </div>
    </section>
  )
}
