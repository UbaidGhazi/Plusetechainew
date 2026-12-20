import { PLANS } from '@pulse/shared'
import { FAQ } from './content.js'
import { Mascot } from './Mascot.jsx'

// Questions and answers before the final call to action: one list with thin dividers, no topic
// filter. Each answer opens when its question is clicked (native <details>, so it works by keyboard and
// screen readers, and every answer stays in the page for search engines).
// "Chat with us" opens the Deskavo assistant; the mascot from the hero floats beside the heading.

const live = PLANS.filter((p) => !p.comingSoon).map((p) => p.name)
const LIVE = live.length > 1 ? `${live.slice(0, -1).join(', ')} and ${live.at(-1)}` : live[0]

export function FaqSection() {
  return (
    <section id="faq" aria-labelledby="faq-title" className="faq-bg scroll-mt-16">
      <div className="mx-auto max-w-7xl px-4 py-16 md:px-12 md:py-28">
        <div className="md:grid md:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] md:gap-16">
          <div className="md:sticky md:top-28 md:self-start">
            <Mascot className="faq-mascot size-20 md:size-24" />
            <h2 id="faq-title" className="mt-6 max-w-sm text-[2rem] leading-[1.08] font-semibold tracking-[-0.03em] text-navy md:mt-8 md:text-[3rem]">
              {FAQ.headline}
            </h2>
            <p className="mt-4 text-base text-text-2">{FAQ.sub}</p>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event('deskavo:open-assistant'))}
              className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-pill text-sm font-medium text-navy underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue md:text-base"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 5h16v11H9l-5 4V5z" />
              </svg>
              {FAQ.help}
            </button>
          </div>

          <div className="mt-10 divide-y divide-navy/10 border-y border-navy/10 md:mt-0">
            {FAQ.items.map(({ q, a }) => (
              <details key={q} className="group">
                <summary className="flex min-h-15 cursor-pointer list-none items-center justify-between gap-4 py-5 text-base font-semibold text-navy focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue md:text-lg [&::-webkit-details-marker]:hidden">
                  {q}
                  <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0 text-text-2 transition-transform duration-200 group-open:rotate-45 motion-reduce:transition-none">
                    <path d="M8 3v10M3 8h10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                  </svg>
                </summary>
                <p className="faq-answer max-w-[65ch] pb-6 text-sm leading-[1.65] text-text-2 md:text-base">{a.replace('{live}', LIVE)}</p>
              </details>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
