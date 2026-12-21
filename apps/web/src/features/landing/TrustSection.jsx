import { useRef, useState } from 'react'
import Check from '~icons/lucide/check'
import X from '~icons/lucide/x'
import { buttonClasses } from '../../components/ui/buttonStyles.js'
import { cx } from '../../lib/cx.js'
import { TRUST } from './content.js'
import { Reveal } from './Reveal.jsx'

// /trust (redesigned 20 Dec 2026, direction B with A's detail grid, after Apple's privacy page and
// Linear's security page, in Deskavo's colours): a sky-blue opening like the demos page, then deep
// navy with slow blue glows behind a does/never table, two statement tiles, four number cards and every
// point in detail. The background moves only by transform and opacity, and stops with Reduce Motion.
// Each detail group keeps its anchor for the footer links (#your-data, #support, #billing).

const NUMBER_TONE = ['trust-num-blue', 'trust-num-deep', 'trust-num-peach', 'trust-num-sky']

export function TrustSection({ level = 2 }) {
  const Heading = `h${level}`
  const Sub = `h${level + 1}`
  const Group = `h${level + 2}`
  return (
    <section id="trust" aria-labelledby="trust-title" className="-mt-17 scroll-mt-16 overflow-hidden">
      {/* Opening: the same sky blue as the top of the demos page, fading into the navy below. */}
      <div data-nav-tone="sky" className="trust-sky relative pt-17">
        <div className="relative mx-auto max-w-5xl px-4 pt-20 pb-40 text-center md:pt-28 md:pb-56">
          <Reveal as="p" index={0} className="inline-block rounded-pill bg-page/60 px-3.5 py-1 text-sm font-medium text-blue-ink backdrop-blur-sm">
            {TRUST.tag}
          </Reveal>
          <Reveal as={Heading} index={1} id="trust-title" className="mx-auto mt-6 max-w-4xl text-[2.6rem] leading-[1.02] font-semibold tracking-[-0.045em] text-balance text-dark-1 sm:text-6xl lg:text-[5rem]">
            {TRUST.hero}
          </Reveal>
          <Reveal as="p" index={2} className="mx-auto mt-6 max-w-2xl text-[17px] leading-[1.55] text-pretty text-text/80 sm:text-xl">
            {TRUST.headline} {TRUST.sub}
          </Reveal>
        </div>
      </div>

      {/* Deep navy, with slow glows. */}
      <div className="trust-night relative text-white">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <span className="trust-glow trust-glow-a" />
          <span className="trust-glow trust-glow-b" />
        </div>

        <div className="relative mx-auto max-w-5xl px-4 pt-8 md:pt-12">
          {/* Does / never */}
          <Sub className="text-white text-[2rem] leading-[1.06] font-semibold tracking-[-0.03em] text-balance md:text-[3.25rem]">{TRUST.compare.title}</Sub>
          <table className="mt-10 w-full border-collapse text-left text-[15px] md:text-base">
            <caption className="sr-only">What Deskavo does and never does</caption>
            <thead>
              <tr className="text-[13px] text-white/60">
                <th scope="col" className="pb-3 font-normal"><span className="sr-only">Promise</span></th>
                <th scope="col" className="w-24 pb-3 text-center font-normal md:w-32">{TRUST.compare.yes}</th>
                <th scope="col" className="w-24 pb-3 text-center font-normal md:w-32">{TRUST.compare.no}</th>
              </tr>
            </thead>
            <tbody>
              {TRUST.compare.rows.map(([text, kind]) => (
                <tr key={text} className="border-t border-white/12 last:border-b">
                  <th scope="row" className="py-4 pr-4 font-normal">{text}</th>
                  <td className="text-center">{kind === 'yes' && <Mark yes />}</td>
                  <td className="text-center">{kind === 'no' && <Mark />}</td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Two statement tiles: the first words white, the rest soft grey. */}
          <Sub className="text-white mt-28 text-[2rem] leading-[1.06] font-semibold tracking-[-0.03em] md:mt-36 md:text-[3.25rem]">{TRUST.tiles.title}</Sub>
          <div className="mt-10 grid gap-4 md:grid-cols-2 md:gap-5">
            {TRUST.tiles.items.map(([lead, rest], i) => (
              <div key={lead} className={cx('trust-tile flex min-h-64 rounded-[26px] p-7 md:min-h-[22rem] md:p-9', i === 0 ? 'items-start' : 'items-end')}>
                <p className="text-[1.375rem] leading-[1.28] tracking-[-0.015em] md:text-[1.75rem]">
                  <span className="text-white">{lead}</span> <span className="text-white/55">{rest}</span>
                </p>
              </div>
            ))}
          </div>

          {/* Four numbers, in the site's blue, deep blue, peach and sky. */}
          <Sub className="text-white mt-28 text-[2rem] leading-[1.06] font-semibold tracking-[-0.03em] md:mt-36 md:text-[3.25rem]">{TRUST.numbers.title}</Sub>
        </div>
        <NumberCards items={TRUST.numbers.items} />

        {/* Every point, grouped: a label on the left, the points beside it. */}
        <div className="relative mx-auto max-w-5xl px-4 pt-28 md:pt-36">
          <Sub className="text-white text-[2rem] leading-[1.06] font-semibold tracking-[-0.03em] md:text-[2.5rem]">{TRUST.details}</Sub>
          <div className="mt-8">
            {TRUST.groups.map((g) => (
              <article key={g.id} id={g.id} aria-labelledby={`${g.id}-title`} className="grid scroll-mt-24 gap-5 border-t border-white/12 py-9 md:grid-cols-[14rem_minmax(0,1fr)] md:gap-10">
                <div>
                  <Group id={`${g.id}-title`} className="text-lg font-medium text-white">{g.title}</Group>
                  {g.link && (
                    <a href={g.link.href} className="a-colors mt-2 inline-flex min-h-11 items-center text-sm font-medium text-blue-tint underline-offset-4 hover:text-white hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
                      {g.link.label} <span aria-hidden="true">&nbsp;›</span>
                    </a>
                  )}
                </div>
                <ul className="grid gap-x-10 gap-y-5 text-[15px] leading-[1.6] text-white/70 sm:grid-cols-2">
                  {g.points.map((p) => (
                    <li key={p} className="flex gap-3">
                      <span aria-hidden="true" className="mt-2.5 size-1.5 shrink-0 rounded-pill bg-blue" />
                      {p}
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </div>

        {/* Closing: centred, then straight into the navy footer. */}
        <div className="relative mx-auto max-w-5xl px-4 pt-28 pb-32 text-center md:pt-36 md:pb-40">
          <p className="text-[2.4rem] leading-[1.04] font-semibold tracking-[-0.035em] md:text-[3.75rem]">{TRUST.cta.title}</p>
          <p className="mt-3 text-lg text-white/65 md:text-xl">{TRUST.cta.sub}</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <a href="/demo" className={buttonClasses({ variant: 'brand' })}>{TRUST.cta.primary}</a>
            <a href="/pricing" className={cx(buttonClasses({ variant: 'secondary' }), 'border-white/25 bg-transparent text-white hover:bg-white/10')}>{TRUST.cta.secondary}</a>
          </div>
        </div>
      </div>
    </section>
  )
}

function Mark({ yes = false }) {
  return (
    <span className={cx('inline-grid size-7 place-items-center rounded-pill', yes ? 'bg-mint text-booked-ink' : 'bg-danger-bg text-danger')}>
      {yes ? <Check className="size-4" aria-label="Yes" role="img" /> : <X className="size-4" aria-label="Never" role="img" />}
    </span>
  )
}

// Phones: the four cards turn like the voice demo (centre card in front, neighbours tilted behind),
// with swipe, arrows and dots. From md up they sit side by side as a plain grid.
function NumberCards({ items }) {
  const [on, setOn] = useState(0)
  const touch = useRef(null)
  const go = (i) => setOn((i + items.length) % items.length)
  const onTouchStart = (e) => (touch.current = e.touches[0].clientX)
  const onTouchEnd = (e) => {
    if (touch.current == null) return
    const dx = e.changedTouches[0].clientX - touch.current
    touch.current = null
    if (Math.abs(dx) > 40) go(on + (dx < 0 ? 1 : -1))
  }
  return (
    <div className="relative mx-auto mt-10 max-w-5xl px-4">
      <div className="flex items-center gap-1.5 md:block">
        <button type="button" onClick={() => go(on - 1)} aria-label="Previous card" className="voice-arrow md:hidden">‹</button>
        <ul className="bill-stage min-w-0 flex-1" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
          {items.map(([n, text], k) => {
            const d = ((k - on + items.length + 1) % items.length) - 1
            const place = d === 0 ? 'bill-on' : d === -1 ? 'bill-left' : d === 1 ? 'bill-right' : 'bill-away'
            return (
              <li key={n} onClick={() => d !== 0 && go(k)} className={cx('trust-num bill-card flex flex-col justify-between rounded-[26px] p-6', NUMBER_TONE[k], place)}>
                <span className="text-[3rem] leading-none font-semibold tracking-[-0.04em]">{n}</span>
                <span className="text-[1.125rem] leading-snug">{text}</span>
              </li>
            )
          })}
        </ul>
        <button type="button" onClick={() => go(on + 1)} aria-label="Next card" className="voice-arrow md:hidden">›</button>
      </div>
      <div className="mt-4 flex justify-center gap-2 md:hidden" aria-hidden="true">
        {items.map(([n], k) => (
          <span key={n} className={cx('h-2 rounded-pill transition-all duration-300', k === on ? 'w-6 bg-navy' : 'w-2 bg-line-3')} />
        ))}
      </div>
    </div>
  )
}
