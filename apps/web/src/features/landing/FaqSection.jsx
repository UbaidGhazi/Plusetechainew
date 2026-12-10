import { PLANS } from '@pulse/shared'
import { FAQ } from './content.js'

// Questions and answers before the final call to action (website review, page order item 10).
// Native <details>, so each answer opens by keyboard and screen readers announce it.

const live = PLANS.filter((p) => !p.comingSoon).map((p) => p.name)
const LIVE = live.length > 1 ? `${live.slice(0, -1).join(', ')} and ${live.at(-1)}` : live[0]

export function FaqSection() {
  return (
    <section id="faq" aria-labelledby="faq-title" className="scroll-mt-16 bg-soft">
      <div className="mx-auto max-w-7xl border-x-[0.5px] border-line-2 px-4 py-14 md:px-12 md:py-24">
        <div className="md:grid md:grid-cols-[1fr_2fr] md:gap-12">
          <div>
            <span className="inline-block rounded-control bg-blue-tint px-2.5 py-1 text-sm font-medium text-blue-ink">{FAQ.tag}</span>
            <h2 id="faq-title" className="mt-5 text-[1.75rem] leading-[1.15] font-semibold tracking-[-0.03em] md:mt-6 md:text-[2.75rem] md:leading-[1.1]">
              {FAQ.headline}
            </h2>
          </div>
          <div className="mt-8 divide-y-[0.5px] divide-line-3 border-y-[0.5px] border-line-3 md:mt-0">
            {FAQ.items.map(({ q, a }) => (
              <details key={q} className="group">
                <summary className="a-colors flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 text-base font-medium text-text-strong focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue md:text-lg [&::-webkit-details-marker]:hidden">
                  {q}
                  <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-pill border-[0.5px] border-line-4 text-text-2 transition-transform duration-200 group-open:rotate-45 motion-reduce:transition-none">+</span>
                </summary>
                <p className="pb-5 text-sm leading-[1.55] text-text-2 md:text-base">{a.replace('{live}', LIVE)}</p>
              </details>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
