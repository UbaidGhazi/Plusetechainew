import { SOLUTIONS, planByCode } from '@pulse/shared'
import { buttonClasses } from '../components/ui/buttonStyles.js'
import { AGENTS, ASSISTANTS_PAGE as COPY, ASSISTANT_DETAILS } from '../features/landing/content.js'
import { Words, ZigzagList } from '../features/landing/ZigzagList.jsx'
import { cx } from '../lib/cx.js'
import { usePageMeta } from '../lib/seo.js'

// /assistants: all eight assistants (24 Dec 2026), in the GrowthOS page's style: the live ones on the
// light sky, then the Trust page's night with the ones coming soon. Which is which comes from
// `comingSoon` in plans.js, so an assistant moves up by itself when it goes live. Each one is
// four short lines; a live one links to its own demo on /demos. The separate product pages are gone: old
// /solutions links land on the assistant here.
const ALL = AGENTS.map((a) => {
  const plan = planByCode(a.code)
  return {
    // The old product pages' names, so /solutions/<slug> can land on #<slug>.
    id: SOLUTIONS.find((s) => s.planCode === a.code)?.slug ?? a.code,
    soon: !!plan.comingSoon,
    title: plan.name,
    more: <Details plan={plan} />,
  }
})
const LIVE = ALL.filter((a) => !a.soon)
const SOON = ALL.filter((a) => a.soon)

const H2 = 'text-[2.4rem] leading-[1.04] font-semibold tracking-[-0.035em] md:text-[4rem]'

export default function Assistants() {
  usePageMeta('/assistants')
  return (
    <>
      <div className="price-page relative -mt-17 overflow-hidden pt-17">
        <div className="mx-auto max-w-6xl px-4 pt-14 pb-20 md:px-8 md:pt-24 md:pb-28">
          <h1 className="max-w-4xl text-[2.6rem] leading-[1.03] font-semibold tracking-[-0.045em] text-balance text-navy sm:text-6xl lg:text-[4.25rem]">{COPY.title}</h1>
          <p className="mt-6 max-w-xl text-[17px] leading-[1.6] text-text">{COPY.sub}</p>
          <section aria-labelledby="live-title" className="mt-16 md:mt-20">
            <h2 id="live-title" className={`${H2} text-navy`}>{COPY.live}</h2>
            <ZigzagList items={LIVE} className="mt-12 md:mt-16" />
          </section>
        </div>
      </div>

      <div aria-hidden="true" className="growth-dusk" />
      <div className="trust-night relative overflow-hidden text-white">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <span className="trust-glow trust-glow-a" />
          <span className="trust-glow trust-glow-b" />
        </div>
        <section aria-labelledby="soon-title" className="relative mx-auto max-w-6xl px-4 pt-10 pb-28 md:px-8 md:pt-14 md:pb-40">
          <h2 id="soon-title" className={`${H2} text-white`}>{COPY.soon}</h2>
          <ZigzagList dark items={SOON} start={LIVE.length + 1} className="mt-14 md:mt-24" />
          <p className="mt-28 text-center md:mt-40">
            <a href="/demo" className={buttonClasses({ variant: 'brand' })}>{COPY.cta}</a>
          </p>
        </section>
      </div>
    </>
  )
}

/** The description: four short lines, one after another, then the assistant's own demo once it is live. */
function Details({ plan }) {
  const { lines, demo } = ASSISTANT_DETAILS[plan.code]
  const dark = plan.comingSoon
  return (
    <>
      <ul className={cx('mt-4 space-y-2 text-[17px] leading-[1.5] md:mt-6 md:space-y-3 md:text-xl', dark ? 'text-white/80' : 'text-text')}>
        {lines.map((line, i) => (
          <li key={line}>
            <Words text={line} from={4 + i * 3} step={0.6} />
          </li>
        ))}
      </ul>
      {demo && (
        <a href={`/demos#${demo}`} aria-label={`${COPY.demo}: ${plan.name}`} className={buttonClasses({ variant: 'brand', className: 'mt-6 md:mt-8' })}>{COPY.demo}</a>
      )}
    </>
  )
}
