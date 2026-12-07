import { SOLUTIONS, planByCode, priceLine } from '@pulse/shared'
import { StatusBadge } from '../../components/ui/StatusBadge.jsx'
import { buttonClasses } from '../../components/ui/buttonStyles.js'
import { cx } from '../../lib/cx.js'
import { EXAMPLES, OFFERS_INTRO, SOLUTION_COPY } from './content.js'
import { Reveal } from './Reveal.jsx'

// Homepage "Three ways to start": the three Solutions products (prices from the plans config)
// and two worked examples marked as sample data. Longer detail lives on /solutions pages.

const TINTS = ['price-peach', 'price-blue', 'price-lilac']

/** 'One business, {voiceMinutes} minutes' -> 'One business, 200 minutes', from the plan's allowances. */
const fill = (text, plan) => text.replace(/\{(\w+)\}/g, (_, key) => (plan.allowances?.[key] ?? '').toLocaleString('en-CA'))

function OfferCard({ solution, index }) {
  const plan = planByCode(solution.planCode)
  const copy = SOLUTION_COPY[solution.planCode]
  const base = `/solutions/${solution.slug}`
  return (
    <Reveal as="li" index={index} className="relative flex flex-col overflow-hidden rounded-[20px] border-[0.5px] border-line-2 bg-page p-6 shadow-[0_12px_32px_-24px_rgb(60_50_120/0.35)]">
      <div aria-hidden="true" className={cx('price-wash pointer-events-none absolute inset-x-0 top-0 h-40', TINTS[index % TINTS.length])} />
      <div className="relative flex flex-1 flex-col">
        <h3 className="text-xl font-semibold text-text-strong">{plan.name}</h3>
        <p className="mt-2 font-semibold text-text-strong" data-testid={`offer-price-${solution.slug}`}>
          {priceLine(plan)}
        </p>
        <p className="mt-3 text-sm text-text-2">{fill(copy.text, plan)}</p>
        <p className="mt-3 text-sm font-medium text-text">{copy.note}</p>
        <div className="mt-auto flex flex-wrap gap-2 pt-6">
          <a href={base} aria-label={`${OFFERS_INTRO.learn} about ${plan.name}`} className={buttonClasses({ variant: 'secondary' })}>
            {OFFERS_INTRO.learn}
          </a>
          <a href={`${base}/demo`} aria-label={`${OFFERS_INTRO.demo}: ${plan.name}`} className={buttonClasses()}>
            {OFFERS_INTRO.demo}
          </a>
        </div>
      </div>
    </Reveal>
  )
}

function Example({ example, index }) {
  const { lead } = example
  return (
    <Reveal as="li" index={index} className="rounded-[20px] border-[0.5px] border-line-2 bg-page p-5 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-text-strong">
          {example.business} · <span className="font-normal text-text-2">{example.channel}</span>
        </p>
        <span className="rounded-pill bg-due-bg px-2.5 py-1 text-xs font-semibold text-due-ink">Sample data</span>
      </div>
      <p className="mt-1 text-xs text-text-2">{example.when}</p>
      <p className="mt-4 rounded-[14px] rounded-tl-[4px] bg-soft-2 px-4 py-3 text-sm text-text">“{example.message}”</p>
      <p aria-hidden="true" className="my-2 text-center text-text-2">↓</p>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-2 rounded-[14px] border-[0.5px] border-line-2 bg-soft p-4 text-sm">
        <dt className="text-text-2">Contact</dt>
        <dd className="min-w-0 break-words text-text">{lead.contact}</dd>
        <dt className="text-text-2">Request</dt>
        <dd className="text-text">{lead.request}</dd>
        <dt className="text-text-2">Status</dt>
        <dd>
          <StatusBadge status={lead.status} />
        </dd>
        <dt className="text-text-2">Next action</dt>
        <dd className="text-text">{lead.next}</dd>
        <dt className="text-text-2">Due</dt>
        <dd className="font-mono text-text">{lead.due}</dd>
      </dl>
    </Reveal>
  )
}

export function OffersSection() {
  return (
    <section id="solutions" aria-labelledby="offers-title" className="price-page scroll-mt-16 px-4 py-16 md:py-24">
      <div className="mx-auto max-w-6xl">
        <div className="text-center">
          <p className="text-sm font-semibold tracking-wide text-text-2 uppercase">{OFFERS_INTRO.tag}</p>
          <h2 id="offers-title" className="mt-2 text-3xl font-semibold tracking-[-0.03em] md:text-5xl">
            {OFFERS_INTRO.title}
          </h2>
          <p className="mt-3 text-text-2 md:text-lg">{OFFERS_INTRO.sub}</p>
        </div>

        <ul className="mt-10 grid gap-4 md:mt-14 md:grid-cols-3">
          {SOLUTIONS.map((s, i) => (
            <OfferCard key={s.slug} solution={s} index={i} />
          ))}
        </ul>

        <h3 className="mt-16 text-center text-xl font-semibold md:mt-20 md:text-2xl">{OFFERS_INTRO.examplesTitle}</h3>
        <ul className="mt-6 grid gap-4 md:grid-cols-2">
          {EXAMPLES.map((e, i) => (
            <Example key={e.key} example={e} index={i} />
          ))}
        </ul>
      </div>
    </section>
  )
}
