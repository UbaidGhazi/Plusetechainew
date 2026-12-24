import { GROWTH } from '@pulse/shared/siteCopy/growth.js'
import { buttonClasses } from '../components/ui/buttonStyles.js'
import { GrowthCards } from '../features/growth/GrowthCards.jsx'
import { GrowthPipeline } from '../features/growth/GrowthPipeline.jsx'
import { ComingSoon } from '../features/landing/PlanStatus.jsx'
import { Reveal } from '../features/landing/Reveal.jsx'
import { Words, ZigzagList } from '../features/landing/ZigzagList.jsx'
import { usePageMeta } from '../lib/seo.js'

// /growthos: Business GrowthOS, the managed campaign service (24 Dec 2026). A sky-blue opening like
// the pricing page, the two offers, then the Trust page's navy with three example businesses
// and a last call to action.
const REQUEST = '/demo?package=growth_pilot'

export default function GrowthOS() {
  usePageMeta('/growthos')
  return (
    <>
      <section aria-labelledby="growth-title" className="price-page relative -mt-17 overflow-hidden pt-17">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 pt-14 pb-16 md:px-8 md:pt-24 md:pb-24 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-16">
          <div>
            <p className="flex flex-wrap items-center gap-2">
              <span className="inline-block rounded-pill bg-page/60 px-3.5 py-1 text-sm font-medium text-blue-ink">{GROWTH.tag}</span>
              <ComingSoon />
            </p>
            <h1 id="growth-title" className="mt-6 text-[2.6rem] leading-[1.03] font-semibold tracking-[-0.045em] text-balance text-navy sm:text-6xl lg:text-[4.25rem]">{GROWTH.title}</h1>
            <p className="mt-6 max-w-xl text-[17px] leading-[1.6] text-text">{GROWTH.sub}</p>
            <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3">
              <a href={REQUEST} className={buttonClasses({ variant: 'brand' })}>{GROWTH.cta}</a>
              <span className="text-sm text-text">{GROWTH.ctaNote}</span>
            </div>
          </div>
          <GrowthPipeline />
        </div>
        <Reveal as="dl" className="mx-auto grid max-w-6xl gap-9 px-4 pb-20 md:grid-cols-3 md:gap-8 md:px-8 md:pb-28">
          {GROWTH.focus.map((f, i) => (
            <div key={f.title} className="relative pt-5">
              <span aria-hidden="true" className="gw-line absolute inset-x-0 top-0 h-0.5 rounded-pill bg-blue" style={{ '--w': i * 5 }} />
              <dt className="font-display text-2xl font-semibold tracking-[-0.03em] text-navy md:text-[1.75rem]"><Words text={f.title} from={i * 5} /></dt>
              <dd className="mt-1.5 text-[17px] leading-[1.5] text-text"><Words text={f.text} from={i * 5 + 2} /></dd>
            </div>
          ))}
        </Reveal>
      </section>

      <section id="packages" aria-labelledby="growth-pricing-title" className="scroll-mt-24 bg-page px-4 pb-20 md:px-8 md:pb-28">
        <div className="mx-auto max-w-5xl">
          <h2 id="growth-pricing-title" className="text-3xl font-semibold tracking-[-0.035em] text-navy md:text-5xl">{GROWTH.pricing.title}</h2>
          <p className="mt-3 text-text-2 md:text-lg">{GROWTH.pricing.text}</p>
          <GrowthCards className="mt-8 md:mt-10" />
          <p className="mt-6 text-sm text-text-2">{GROWTH.pricing.note}</p>
        </div>
      </section>

      {/* The Trust page's night: white fades into navy with slow glows, then straight into the footer. */}
      <div aria-hidden="true" className="growth-dusk" />
      <div className="trust-night relative overflow-hidden text-white">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <span className="trust-glow trust-glow-a" />
          <span className="trust-glow trust-glow-b" />
        </div>

        <section aria-labelledby="growth-fits-title" className="relative mx-auto max-w-6xl px-4 pt-10 md:px-8 md:pt-14">
          <h2 id="growth-fits-title" className="text-[2rem] leading-[1.06] font-semibold tracking-[-0.03em] text-white md:text-[3.25rem]">{GROWTH.fits.title}</h2>
          <ZigzagList dark items={GROWTH.fits.items} className="mt-20 md:mt-28" />
          <div className="mt-28 grid gap-3 border-t border-white/12 pt-8 md:mt-40 md:grid-cols-[18rem_minmax(0,1fr)] md:gap-10">
            <h3 className="text-lg font-medium text-white">{GROWTH.control.title}</h3>
            <p className="max-w-3xl leading-[1.6] text-white/70">{GROWTH.control.text}</p>
          </div>
        </section>

        <section aria-labelledby="growth-close-title" className="relative mx-auto max-w-5xl px-4 pt-28 pb-32 text-center md:pt-36 md:pb-40">
          <h2 id="growth-close-title" className="text-[2.4rem] leading-[1.04] font-semibold tracking-[-0.035em] text-balance text-white md:text-[3.75rem]">{GROWTH.close}</h2>
          <a href={REQUEST} className={buttonClasses({ variant: 'brand', className: 'mt-8' })}>{GROWTH.cta}</a>
        </section>
      </div>
    </>
  )
}
