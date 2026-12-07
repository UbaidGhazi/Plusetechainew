import { SOLUTIONS } from '@pulse/shared'
import { OfferCard } from '../features/landing/OffersSection.jsx'
import { Reveal } from '../features/landing/Reveal.jsx'
import { BRAND } from '../features/landing/content.js'
import { SOLUTIONS_PAGE } from '../features/solutions/content.js'
import { useTitle } from '../lib/useTitle.js'

// /solutions: the three products as cards, each with its price from the plans config,
// "Learn more" (product page) and "Try the demo" (demo page).
export default function Solutions() {
  useTitle(`${SOLUTIONS_PAGE.title} · ${BRAND}`)

  return (
    <section aria-labelledby="solutions-title" className="price-page relative overflow-hidden">
      <div className="relative mx-auto max-w-6xl px-4 pt-16 pb-20 md:px-8 md:pt-24 md:pb-28">
        <Reveal className="mx-auto max-w-3xl text-center">
          <span className="inline-block rounded-control bg-blue-tint px-2.5 py-1 text-sm font-medium text-blue-ink">{SOLUTIONS_PAGE.tag}</span>
          <h1 id="solutions-title" className="mt-6 text-4xl leading-[1.05] font-semibold tracking-[-0.04em] text-balance md:text-6xl">
            {SOLUTIONS_PAGE.heading}
          </h1>
          <p className="mt-5 text-text-2 md:text-lg">{SOLUTIONS_PAGE.sub}</p>
        </Reveal>

        <ul className="mt-12 grid gap-4 md:mt-16 md:grid-cols-3">
          {SOLUTIONS.map((s, i) => (
            <OfferCard key={s.slug} solution={s} index={i} Heading="h2" />
          ))}
        </ul>

        <p className="mx-auto mt-10 max-w-2xl text-center text-sm text-text-2">{SOLUTIONS_PAGE.rule}</p>
      </div>
    </section>
  )
}
