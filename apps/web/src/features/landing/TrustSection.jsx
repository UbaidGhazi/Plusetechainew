import { TRUST } from './content.js'

// "Trust, privacy and support": what Deskavo keeps, how businesses stay separate, how support and
// billing work (website review, P1). Each group has its own anchor for the footer links.

export function TrustSection({ level = 2 }) {
  const Heading = `h${level}`
  return (
    <section id="trust" aria-labelledby="trust-title" className="scroll-mt-16 bg-page">
      <div className="mx-auto max-w-7xl border-x-[0.5px] border-line-2 px-4 py-14 md:px-12 md:py-24">
        <span className="inline-block rounded-control bg-blue-tint px-2.5 py-1 text-sm font-medium text-blue-ink">{TRUST.tag}</span>
        <Heading id="trust-title" className="mt-5 max-w-3xl text-[1.75rem] leading-[1.15] font-semibold tracking-[-0.03em] text-balance md:mt-6 md:text-[2.75rem] md:leading-[1.1]">
          {TRUST.headline}
        </Heading>
        <p className="mt-3 max-w-3xl text-base leading-[1.55] text-text-2 md:mt-4 md:text-xl">{TRUST.sub}</p>

        <div className="mt-10 grid gap-4 md:mt-14 md:grid-cols-3 md:gap-5">
          {TRUST.groups.map((g) => (
            <article key={g.id} id={g.id} aria-labelledby={`${g.id}-title`} className="flex scroll-mt-24 flex-col rounded-[16px] border-[0.5px] border-line-3 bg-soft p-5 md:p-6">
              <h3 id={`${g.id}-title`} className="text-lg font-semibold tracking-[-0.01em] text-text-strong">{g.title}</h3>
              <ul className="mt-4 flex-1 space-y-3 text-sm leading-[1.55] text-text md:text-[0.9375rem]">
                {g.points.map((p) => (
                  <li key={p} className="flex gap-2.5">
                    <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-pill bg-blue" />
                    {p}
                  </li>
                ))}
              </ul>
              {g.link && (
                <a href={g.link.href} className="a-colors mt-5 inline-flex min-h-11 items-center self-start text-sm font-medium text-blue-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue">
                  {g.link.label} <span aria-hidden="true">&nbsp;→</span>
                </a>
              )}
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
