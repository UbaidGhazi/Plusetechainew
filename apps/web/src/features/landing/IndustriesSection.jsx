import { INDUSTRIES } from './content.js'

// "Industries" (website review page 8): the kinds of service business Deskavo is for, and what
// each one uses it for. Administrative inquiries only: no advice.

export function IndustriesSection() {
  return (
    <section id="industries" aria-labelledby="industries-title" className="scroll-mt-16 bg-soft">
      <div className="mx-auto max-w-7xl border-x-[0.5px] border-line-2 px-4 py-14 md:px-12 md:py-24">
        <span className="inline-block rounded-control bg-blue-tint px-2.5 py-1 text-sm font-medium text-blue-ink">{INDUSTRIES.tag}</span>
        <h2 id="industries-title" className="mt-5 text-[1.75rem] leading-[1.15] font-semibold tracking-[-0.03em] text-balance md:mt-6 md:text-[2.75rem] md:leading-[1.1]">
          {INDUSTRIES.headline}
        </h2>
        <p className="mt-3 max-w-3xl text-base leading-[1.55] text-text-2 md:mt-4 md:text-xl">{INDUSTRIES.sub}</p>
        <ul className="mt-10 grid gap-3 sm:grid-cols-2 md:mt-14 lg:grid-cols-5">
          {INDUSTRIES.items.map((i) => (
            <li key={i.name} className="rounded-[14px] border-[0.5px] border-line-3 bg-page p-4">
              <p className="font-display text-base font-semibold text-text-strong">{i.name}</p>
              <p className="mt-1 text-sm leading-[1.5] text-text-2">{i.use}</p>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-sm text-text-2">{INDUSTRIES.note}</p>
      </div>
    </section>
  )
}
