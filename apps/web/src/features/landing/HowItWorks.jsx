import { STEPS } from './content.js'
import { Reveal } from './Reveal.jsx'

/** Three numbered steps that reveal in order; on desktop a connector line wipes left to right. */
export function HowItWorks() {
  return (
    <section id="how" aria-labelledby="how-title" className="scroll-mt-16 px-4 py-10 md:py-16">
      <div className="mx-auto max-w-6xl">
        <h2 id="how-title" className="text-3xl font-semibold tracking-tight">How it works</h2>
        <div className="relative mt-10">
          <div aria-hidden="true" className="a-wipe absolute top-5 right-[16%] left-[16%] hidden h-px bg-line-4 md:block" />
          <ol className="relative grid gap-8 md:grid-cols-3">
            {STEPS.map((step, i) => (
              <Reveal as="li" key={step.title} index={i} className="md:text-center">
                <span className="inline-flex size-10 items-center justify-center rounded-pill border border-line-4 bg-page font-mono text-sm font-semibold text-text-strong">
                  {i + 1}
                </span>
                <h3 className="mt-4 text-lg font-semibold">{step.title}</h3>
                <p className="mt-1 text-text-2 md:mx-auto md:max-w-xs">{step.text}</p>
              </Reveal>
            ))}
          </ol>
        </div>
      </div>
    </section>
  )
}
