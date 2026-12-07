import { GROWTH } from './content.js'
import { Reveal } from './Reveal.jsx'
import { clamp01, useScrollVars } from './useScrollVars.js'

// "Built to grow": copy and four facts on the left, a rising curve across the section. As the
// visitor scrolls through, the blue line draws upward and the light-blue ruled area under it fills
// in (--g, 0 → 1). With reduced motion the curve is simply shown whole (.growth-* in index.css).

// The curve in a 1000 x 600 box: flat along the bottom-left, rising steeply to the top-right.
const CURVE = 'M0 560 C 420 560, 720 470, 1000 0'
const AREA = `${CURVE} L 1000 600 L 0 600 Z`

export function GrowthSection() {
  const ref = useScrollVars((el, vh) => {
    const r = el.getBoundingClientRect()
    // Starts as the section's top enters the lower fifth of the screen; complete once the
    // section has scrolled about half its height past the top of the screen.
    return { '--g': clamp01((vh * 0.8 - r.top) / (r.height * 0.75)) }
  })

  return (
    <section ref={ref} aria-labelledby="growth-title" className="growth relative overflow-hidden bg-page">
      <div className="relative mx-auto max-w-7xl border-x-[0.5px] border-line-2">
        <div className="relative z-10 px-6 pt-16 pb-6 md:px-16 md:pt-28 md:pb-10 lg:py-44">
          <Reveal as="p">
            <span className="inline-block rounded-control bg-blue-tint px-2.5 py-1 text-sm font-medium text-blue-ink">{GROWTH.tag}</span>
          </Reveal>
          <Reveal as="h2" index={1} id="growth-title" className="mt-6 max-w-xl text-[1.75rem] leading-[1.15] sm:text-4xl md:mt-8 md:leading-[1.1] font-semibold tracking-[-0.03em] text-balance md:text-5xl">
            {GROWTH.headline} <span className="text-text-2">{GROWTH.sub}</span>
          </Reveal>
          <dl className="mt-10 grid max-w-xl grid-cols-2 gap-x-5 gap-y-7 md:mt-16 md:gap-x-10">
            {GROWTH.stats.map((s, i) => (
              <Reveal key={s.label} index={i + 2} className="flex flex-col-reverse border-l-2 border-blue pl-3.5 md:pl-6">
                <dt className="mt-1 text-[0.8125rem] leading-snug text-text-2 sm:text-sm md:text-base">{s.label}</dt>
                <dd className="text-[1.625rem] font-medium sm:text-3xl tracking-[-0.02em] text-text-strong md:text-4xl">{s.value}</dd>
              </Reveal>
            ))}
          </dl>
        </div>

        <svg aria-hidden="true" viewBox="0 0 1000 600" preserveAspectRatio="none" className="growth-chart pointer-events-none block h-64 w-full sm:h-80 md:h-96 lg:absolute lg:inset-0 lg:h-full">
          <defs>
            <pattern id="growth-rules" width="9" height="600" patternUnits="userSpaceOnUse">
              <rect width="0.6" height="600" className="growth-rule" />
            </pattern>
            <linearGradient id="growth-wash" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" className="growth-wash-top" />
              <stop offset="1" className="growth-wash-bottom" />
            </linearGradient>
          </defs>
          <g className="growth-area">
            <path d={AREA} fill="url(#growth-wash)" />
            <path d={AREA} fill="url(#growth-rules)" />
          </g>
          <path d={CURVE} pathLength="1" className="growth-line" fill="none" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
    </section>
  )
}
