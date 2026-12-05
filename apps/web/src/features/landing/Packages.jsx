import { PLANS, formatCad, setupText } from '@pulse/shared'
import { Button } from '../../components/ui/Button.jsx'
import { PACKAGES_INTRO } from './content.js'
import { Reveal } from './Reveal.jsx'

/** 4 per row on desktop, 2 on tablet, 1 on mobile. Cards lift 4 px on hover or keyboard focus. */
export function Packages({ onRequest }) {
  return (
    <section id="packages" aria-labelledby="packages-title" className="scroll-mt-16 px-4 py-10 md:py-16">
      <div className="mx-auto max-w-6xl">
        <h2 id="packages-title" className="text-3xl font-semibold tracking-tight">{PACKAGES_INTRO.title}</h2>
        <p className="mt-2 text-text-2">{PACKAGES_INTRO.text}</p>
        <ul className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          {PLANS.map((plan, i) => (
            <Reveal
              as="li"
              key={plan.code}
              index={i}
              className="a-lift flex flex-col rounded-card border border-line-2 bg-page p-6 focus-within:-translate-y-1 focus-within:shadow-[0_16px_32px_-16px_rgb(16_17_18/0.2)]"
            >
              <h3 className="text-lg font-semibold">{plan.name}</h3>
              <p className="mt-3">
                <span className="font-mono text-3xl font-semibold text-text-strong">{formatCad(plan.monthlyCents)}</span>
                <span className="text-sm text-text-2"> / month</span>
              </p>
              <p className="mt-1 text-sm text-text-2">{setupText(plan)}</p>
              <p className="mt-4 flex-1 text-sm text-text">{plan.limitsText}</p>
              <Button
                variant="secondary"
                className="mt-6 w-full justify-center"
                onClick={() => onRequest(plan.code)}
                aria-label={`Request a demo of ${plan.name}`}
              >
                Request a demo
              </Button>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  )
}
