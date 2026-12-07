import { PROMISE } from './content.js'
import { Reveal } from './Reveal.jsx'

// A large serif line on a dotted page, after Why Deskavo. Deskavo's own promise, signed by
// Deskavo, not an invented customer. It is the first section of the sheet that slides up over
// Why Deskavo (see Subscriptions.jsx).

export function PromiseSection() {
  return (
    <section aria-label="Our promise" className="promise-dots relative">
      <div className="mx-auto max-w-7xl border-x-[0.5px] border-line-2 px-6 py-24 text-center md:py-40">
        <Reveal as="figure" className="mx-auto max-w-5xl">
          <blockquote className="promise-serif text-[2rem] leading-[1.12] tracking-[-0.02em] text-balance text-text-strong sm:text-5xl md:text-6xl lg:text-[4.25rem]">
            <p>
              “{PROMISE.text} <span className="promise-fade">{PROMISE.fade}”</span>
            </p>
          </blockquote>
          <figcaption className="mt-10 text-sm md:mt-14 md:text-base">
            <span className="block font-semibold text-text-strong">{PROMISE.by}</span>
            <span className="mt-1 block text-text-2">{PROMISE.for}</span>
          </figcaption>
        </Reveal>
      </div>
    </section>
  )
}
