import { buttonClasses } from '../../components/ui/buttonStyles.js'
import { HERO } from './content.js'
import { Reveal } from './Reveal.jsx'

export function Hero() {
  return (
    <section aria-labelledby="hero-title" className="relative overflow-hidden bg-linear-to-b from-page to-soft">
      {/* Decorative thin lines that wipe in once. */}
      <svg aria-hidden="true" className="a-wipe pointer-events-none absolute inset-0 size-full text-line-2" preserveAspectRatio="none" viewBox="0 0 1200 600">
        <path d="M0 140 H1200 M0 300 H1200 M0 460 H1200" stroke="currentColor" strokeWidth="1" fill="none" />
        <path d="M200 0 V600 M600 0 V600 M1000 0 V600" stroke="currentColor" strokeWidth="1" fill="none" opacity="0.6" />
      </svg>
      <div className="relative mx-auto max-w-6xl px-4 py-10 md:py-16 lg:py-24">
        <Reveal as="p" index={0} className="font-mono text-xs tracking-wide text-text-2 uppercase">
          {HERO.eyebrow}
        </Reveal>
        <Reveal as="h1" index={1} id="hero-title" className="mt-3 max-w-3xl text-4xl leading-tight font-semibold tracking-tight md:text-5xl lg:text-6xl">
          {HERO.headline}
        </Reveal>
        <Reveal as="p" index={2} className="mt-4 max-w-2xl text-lg text-text-2">
          {HERO.offer}
        </Reveal>
        <Reveal index={3} className="mt-8 flex flex-wrap gap-3">
          <a href="#demo" className={buttonClasses()}>{HERO.primary}</a>
          <a href="#packages" className={buttonClasses({ variant: 'secondary' })}>{HERO.secondary}</a>
        </Reveal>
      </div>
    </section>
  )
}
