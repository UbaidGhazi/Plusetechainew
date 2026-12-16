import { SOLUTIONS, planByCode } from '@pulse/shared'
import { buttonClasses } from '../../components/ui/buttonStyles.js'
import { DEMOS } from './content.js'

// "Try the demos": one card per working demo (/solutions/<slug>/demo), with sample data.

export function DemosSection({ level = 2 }) {
  const Heading = `h${level}`
  return (
    <section id="demos" aria-labelledby="demos-title" className="scroll-mt-16 bg-page">
      <div className="mx-auto max-w-7xl border-x-[0.5px] border-line-2 px-4 py-14 md:px-12 md:py-24">
        <span className="inline-block rounded-control bg-blue-tint px-2.5 py-1 text-sm font-medium text-blue-ink">{DEMOS.tag}</span>
        <Heading id="demos-title" className="mt-5 text-[1.75rem] leading-[1.15] font-semibold tracking-[-0.03em] text-balance md:mt-6 md:text-[2.75rem] md:leading-[1.1]">
          {DEMOS.headline}
        </Heading>
        <p className="mt-3 max-w-3xl text-base leading-[1.55] text-text-2 md:mt-4 md:text-xl">{DEMOS.sub}</p>
        <ul className="mt-10 grid gap-4 md:mt-14 md:grid-cols-3 md:gap-5">
          {SOLUTIONS.map((s) => {
            const name = planByCode(s.planCode).name
            return (
              <li key={s.slug} className="flex flex-col rounded-[16px] border-[0.5px] border-line-3 bg-soft p-5 md:p-6">
                <h3 className="text-lg font-semibold tracking-[-0.01em]">{name}</h3>
                <p className="mt-2 flex-1 text-sm leading-[1.55] text-text-2 md:text-[0.9375rem]">{DEMOS.items[s.slug]}</p>
                <a href={`/solutions/${s.slug}/demo`} aria-label={`${DEMOS.cta}: ${name}`} className={buttonClasses({ variant: 'secondary', className: 'mt-5 self-start' })}>
                  {DEMOS.cta} <span aria-hidden="true">→</span>
                </a>
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}
