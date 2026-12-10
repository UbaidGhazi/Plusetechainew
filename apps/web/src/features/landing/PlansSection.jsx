import { PLANS, formatCad } from '@pulse/shared'
import { buttonClasses } from '../../components/ui/buttonStyles.js'
import { PLANS_INTRO, PRICING } from './content.js'
import { PlanStatus } from './PlanStatus.jsx'

// Compact plan comparison (website review page order: subscription comparison). Prices and status
// come from plans.js; the full table with allowances and setup fees is on /pricing#compare.

export function PlansSection() {
  return (
    <section id="plans" aria-labelledby="plans-title" className="scroll-mt-16 bg-page">
      <div className="mx-auto max-w-7xl border-x-[0.5px] border-line-2 px-4 py-14 md:px-12 md:py-24">
        <span className="inline-block rounded-control bg-blue-tint px-2.5 py-1 text-sm font-medium text-blue-ink">{PLANS_INTRO.tag}</span>
        <h2 id="plans-title" className="mt-5 text-[1.75rem] leading-[1.15] font-semibold tracking-[-0.03em] text-balance md:mt-6 md:text-[2.75rem] md:leading-[1.1]">
          {PLANS_INTRO.headline}
        </h2>
        <p className="mt-3 max-w-3xl text-base leading-[1.55] text-text-2 md:mt-4 md:text-xl">{PLANS_INTRO.sub}</p>
        <ul className="mt-10 divide-y-[0.5px] divide-line-3 border-y-[0.5px] border-line-3 md:mt-14">
          {PLANS.map((p) => (
            <li key={p.code} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 py-4 md:grid-cols-[14rem_1fr_8rem_9rem] md:gap-6">
              <a href={`/pricing#plan-${p.code}`} className="font-display font-semibold text-text-strong underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue">
                {p.name}
              </a>
              <p className="col-start-2 row-start-1 text-right text-sm text-text-strong md:col-start-3 md:text-left">
                <span className="font-semibold">{formatCad(p.monthlyCents)}</span> <span className="text-text-2">/ month</span>
              </p>
              <p className="col-span-2 text-sm text-text-2 md:col-span-1 md:col-start-2 md:row-start-1">{PRICING[p.code].pitch}</p>
              <PlanStatus plan={p} className="col-span-2 md:col-span-1 md:col-start-4 md:row-start-1 md:justify-end" />
            </li>
          ))}
        </ul>
        <a href="/pricing#compare" className={buttonClasses({ className: 'mt-8' })}>{PLANS_INTRO.cta}</a>
      </div>
    </section>
  )
}
