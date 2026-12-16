import { DEMO_CTA } from './content.js'

/**
 * Call to action at the end of the landing page. One gradient (.cta-sky) runs from the FAQ's cream
 * at the top, through sky blue behind the words, to the footer's navy at the bottom, so it blends
 * into both neighbours. The navy round arrow goes to the demo request page (/demo), like
 * every other "Request a demo" button.
 */
export function DemoCta() {
  return (
    <section aria-labelledby="demo-cta-title" className="cta-sky px-4 pt-20 text-center md:pt-32">
      <h2 id="demo-cta-title" className="mx-auto max-w-5xl text-[2.6rem] leading-[1.05] font-extralight tracking-[-0.03em] text-navy sm:text-6xl md:text-7xl lg:text-8xl">
        <span className="block">{DEMO_CTA.lead}</span>
        <span className="cta-rule cta-soft mt-1 inline-block">{DEMO_CTA.soft}</span>
      </h2>

      <a
        href="/demo"
        className="cta-orb mx-auto mt-12 grid size-24 place-items-center rounded-pill bg-navy text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-navy md:mt-16 md:size-28"
      >
        <span className="sr-only">{DEMO_CTA.open}</span>
        <svg aria-hidden="true" viewBox="0 0 24 24" className="cta-orb-arrow size-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M7 17 17 7M9 7h8v8" />
        </svg>
      </a>

      <p className="mx-auto mt-12 max-w-2xl text-base leading-relaxed text-navy/75 md:mt-16 md:text-xl">{DEMO_CTA.text}</p>
      {/* Room for the last stretch of the gradient, where the sky blue deepens into navy. */}
      <div aria-hidden="true" className="h-72 md:h-80" />
    </section>
  )
}
