import { useState } from 'react'
import { PLANS } from '@pulse/shared'
import { cx } from '../../lib/cx.js'
import { FAQ } from './content.js'
import { Mascot } from './Mascot.jsx'

// Questions and answers before the final call to action, grouped by topic: the topic buttons show
// one group at a time. Every answer stays in the page (the others are only hidden), so search
// engines and the prerendered page keep all of them. Native <details>, so each answer opens by
// keyboard and screen readers announce it. "Chat with us" opens the Deskavo assistant; the
// mascot from the hero floats beside the heading.

const live = PLANS.filter((p) => !p.comingSoon).map((p) => p.name)
const LIVE = live.length > 1 ? `${live.slice(0, -1).join(', ')} and ${live.at(-1)}` : live[0]

export function FaqSection() {
  const [group, setGroup] = useState(FAQ.groups[0].id)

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

          <div className="mt-10 md:mt-0">
            <div role="group" aria-label="Question topics" className="flex flex-wrap gap-2">
              {FAQ.groups.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={group === g.id}
                  onClick={() => setGroup(g.id)}
                  className={cx(
                    'a-colors inline-flex min-h-10 items-center gap-2 rounded-pill border-[0.5px] px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue',
                    group === g.id ? 'border-navy bg-navy text-white' : 'biz-chip text-text hover:bg-white',
                  )}
                >
                  {g.label}
                  <span className={cx('text-xs', group === g.id ? 'text-white/70' : 'text-text-2')}>
                    {FAQ.items.filter((f) => f.group === g.id).length}
                  </span>
                </button>
              ))}
            </div>

            <div className="mt-6 space-y-1.5 md:min-h-[21rem]">
              {FAQ.items.map(({ group: g, q, a }) => (
                <details key={q} hidden={g !== group} className="faq-item group rounded-[18px] px-4 md:px-5">
                  <summary className="flex min-h-15 cursor-pointer list-none items-center gap-3.5 py-3 text-base font-medium text-navy focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue md:text-lg [&::-webkit-details-marker]:hidden">
                    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0 text-text-2 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none">
                      <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    {q}
                  </summary>
                  <p className="pb-5 pl-[1.875rem] text-sm leading-[1.6] text-text-2 md:text-base">{a.replace('{live}', LIVE)}</p>
                </details>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
