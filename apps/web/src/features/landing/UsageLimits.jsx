import { useState } from 'react'
import * as Accordion from '@radix-ui/react-accordion'
import { PLANS } from '@pulse/shared'
import { AT_LIMIT, LIMITS_INTRO } from './content.js'
import { Reveal } from './Reveal.jsx'

/** Comparison table on a soft band; below 768 px each package opens as an accordion row. */
export function UsageLimits() {
  const [openItem, setOpenItem] = useState('')

  return (
    <section id="limits" aria-labelledby="limits-title" className="scroll-mt-16 bg-soft px-4 py-10 md:py-16">
      <Reveal className="mx-auto max-w-6xl">
        <h2 id="limits-title" className="text-3xl font-semibold tracking-tight">{LIMITS_INTRO.title}</h2>
        <p className="mt-2 max-w-3xl text-text-2">{LIMITS_INTRO.text}</p>

        <div className="mt-8 hidden overflow-x-auto rounded-card border border-line-3 bg-page md:block">
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">Monthly allowance and what happens at the limit, by package</caption>
            <thead className="bg-soft-2 text-text-2">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">Package</th>
                <th scope="col" className="px-4 py-3 font-medium">Included each month</th>
                <th scope="col" className="px-4 py-3 font-medium">At the limit</th>
              </tr>
            </thead>
            <tbody>
              {PLANS.map((plan) => (
                <tr key={plan.code} className="border-t border-line-3">
                  <th scope="row" className="px-4 py-3 font-medium text-text">{plan.name}</th>
                  <td className="px-4 py-3 text-text">{plan.limitsText}</td>
                  <td className="px-4 py-3 text-text-2">{AT_LIMIT[plan.code]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <Accordion.Root type="single" collapsible value={openItem} onValueChange={setOpenItem} className="mt-8 divide-y divide-line-3 rounded-card border border-line-3 bg-page md:hidden">
          {PLANS.map((plan) => (
            <Accordion.Item key={plan.code} value={plan.code}>
              <Accordion.Header>
                <Accordion.Trigger className="a-colors flex min-h-11 w-full items-center justify-between gap-3 px-4 py-3 text-left font-medium text-text hover:bg-soft focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue">
                  {plan.name}
                  <svg aria-hidden="true" viewBox="0 0 16 16" className={openItem === plan.code ? 'size-4 rotate-180' : 'size-4'}>
                    <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" />
                  </svg>
                </Accordion.Trigger>
              </Accordion.Header>
              <Accordion.Content className={openItem === plan.code ? 'a-acc-open' : 'a-acc-close'}>
                <dl className="space-y-2 px-4 pb-4 text-sm">
                  <div>
                    <dt className="text-text-2">Included each month</dt>
                    <dd className="text-text">{plan.limitsText}</dd>
                  </div>
                  <div>
                    <dt className="text-text-2">At the limit</dt>
                    <dd className="text-text">{AT_LIMIT[plan.code]}</dd>
                  </div>
                </dl>
              </Accordion.Content>
            </Accordion.Item>
          ))}
        </Accordion.Root>
      </Reveal>
    </section>
  )
}
