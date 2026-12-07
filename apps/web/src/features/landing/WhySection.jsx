import { WHY_INTRO, WHY_POINTS } from './content.js'
import { Reveal } from './Reveal.jsx'
import { clamp01, useScrollVars } from './useScrollVars.js'

// "Why Deskavo": a dark band with fine vertical lines, a large glowing horizon arc under the
// headline, then five points in a ruled row. Decoration is CSS only (.why-* in index.css) and
// hidden from screen readers. Motion: only the Reveal fade-ins, which reduced motion turns off.

const ICONS = {
  shield: (
    <>
      <path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z" />
      <path d="M9 12l2 2 4-4" />
    </>
  ),
  check: (
    <>
      <path d="M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-7l-4 3v-3H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" />
      <path d="M9 10.5l2 2 4-4" />
    </>
  ),
  people: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 19a5.5 5.5 0 0 1 11 0" />
      <path d="M15.5 5.5a3 3 0 0 1 0 5.5M17 14.5a5.5 5.5 0 0 1 3.5 4.5" />
    </>
  ),
  inbox: (
    <>
      <path d="M4 13l2.5-7h11L20 13v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-5z" />
      <path d="M4 13h4.5l1 2h5l1-2H20" />
    </>
  ),
  meter: (
    <>
      <path d="M4.5 17a8 8 0 1 1 15 0" />
      <path d="M12 13l3.5-3.5" />
      <path d="M12 17h.01" />
    </>
  ),
}

export function WhySection() {
  // Like the hero: pinned by its foot once all of it has been seen, then the next section slides
  // up over it while its content lifts and fades (--w, 0 → 1).
  const ref = useScrollVars((el, vh) => {
    el.style.top = `${Math.min(0, vh - el.offsetHeight)}px`
    const next = el.nextElementSibling
    return { '--w': next ? clamp01(1 - next.getBoundingClientRect().top / vh) : 0 }
  })
  const [first, ...more] = WHY_INTRO.headline.split(' ')
  const rest = more.join(' ')
  return (
    <section ref={ref} id="why" aria-labelledby="why-title" className="why-section sticky z-0 scroll-mt-16 overflow-hidden text-white">
      <div aria-hidden="true" className="why-lines pointer-events-none absolute inset-0" />
      <div className="why-stage relative mx-auto max-w-7xl border-x-[0.5px] border-white/10">
        <div className="relative px-4 pt-14 text-center sm:pt-20 md:pt-28">
          <Reveal as="p" className="text-sm font-medium text-white/60 md:text-base">
            {WHY_INTRO.tag}
          </Reveal>
          <Reveal as="h2" index={1} id="why-title" className="mt-6">
            <span className="block text-base font-medium text-white/60 md:text-xl">{WHY_INTRO.lead}</span>{' '}
            <span className="mt-2 block text-[clamp(3.25rem,14.5vw,8.5rem)] leading-[0.95] font-semibold tracking-[-0.045em] text-white sm:text-[clamp(3.25rem,11vw,8.5rem)]">
              {/* Two lines on phones ("Full" / "Context"), one line from 640 px. */}
              <span className="block sm:inline">{first}</span> {rest}
            </span>
          </Reveal>
        </div>

        {/* The horizon: a huge dark circle whose rim glows from warm (left) to cool (right). */}
        <div aria-hidden="true" className="why-horizon relative -mt-4 h-[11rem] sm:-mt-10 sm:h-[18rem] md:-mt-16 md:h-[24rem]">
          <div className="why-arc why-arc-glow" />
          <div className="why-arc why-arc-rim" />
          <div className="why-arc why-arc-fill" />
        </div>

        <ul className="relative grid grid-cols-[minmax(0,1fr)] border-t-[0.5px] border-white/10 sm:grid-cols-2 lg:grid-cols-5">
          {WHY_POINTS.map((p, i) => (
            <Reveal
              as="li"
              key={p.lead}
              index={i}
              className="flex flex-col items-center gap-5 border-b-[0.5px] border-white/10 px-6 py-9 text-center sm:min-h-56 sm:items-start sm:justify-between sm:gap-10 sm:p-6 sm:text-left sm:border-r-[0.5px] sm:even:border-r-0 sm:last:col-span-2 sm:last:border-r-0 md:p-7 lg:last:col-span-1 lg:min-h-72 lg:border-b-0 lg:even:border-r-[0.5px] lg:last:border-r-0"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-7 text-white/70" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                {ICONS[p.icon]}
              </svg>
              <div>
                <h3 className="text-base leading-snug font-medium text-white sm:text-lg md:text-xl">{p.lead}</h3>
                <p className="mx-auto mt-2 max-w-xs text-[15px] leading-relaxed text-white/60 sm:text-base sm:mx-0 sm:max-w-none">{p.text}</p>
              </div>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  )
}
