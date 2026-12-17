import { useEffect } from 'react'
import { PLANS, formatCad, setupText } from '@pulse/shared'
import { buttonClasses } from '../components/ui/buttonStyles.js'
import { cx } from '../lib/cx.js'
import { Navbar } from '../features/landing/Navbar.jsx'
import { Footer } from '../features/landing/Footer.jsx'
import { SiteAssistant } from '../features/assistant/SiteAssistant.jsx'
import { Reveal } from '../features/landing/Reveal.jsx'
import { PlanStatus } from '../features/landing/PlanStatus.jsx'
import { usePageMeta } from '../lib/seo.js'
import { UsageLimits } from '../features/landing/UsageLimits.jsx'
import { ALLOWANCE_LABELS, BRAND, COMPARE, LIMITS_INTRO, PRICING, PRICING_CTA, PRICING_GROUPS, PRICING_INTRO } from '../features/landing/content.js'

// /pricing: the four plans available now first, then the four coming soon in their own group
// (website review, 17 Dec 2026). Cards are 4 across from 1024 px, 2 on tablets, 1 on phones. Each
// card has a soft pastel wash at the top, then the price, the buttons and what is included. Only a
// plan available now can be chosen (royal blue button); every plan offers a demo. Prices, setup and
// allowances come from packages/shared/plans.js; wording from content.js.

const LIVE = PLANS.filter((p) => !p.comingSoon)
const SOON = PLANS.filter((p) => p.comingSoon)
const ORDERED = [...LIVE, ...SOON]

// Pastel wash per card, in group order.
const TINT = ['price-peach', 'price-blue', 'price-cyan', 'price-lilac']

function Check() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0 text-text-strong">
      <path d="M3 8.5 6.5 12 13 4.5" stroke="currentColor" strokeWidth="1.3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export default function Pricing() {
  usePageMeta('/pricing')
  // Arriving from another page with a section in the link (/pricing#limits): jump there once rendered.
  useEffect(() => {
    const id = window.location.hash.slice(1)
    if (id) document.getElementById(id)?.scrollIntoView()
  }, [])

  return (
    <div id="top" className="min-h-dvh bg-page">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-control focus:bg-page focus:px-4 focus:py-3 focus:outline-2 focus:outline-blue">
        Skip to main content
      </a>
      <Navbar />
      <main id="main">
        <section aria-labelledby="pricing-title" className="price-page relative overflow-hidden">
          <div className="relative mx-auto max-w-7xl px-4 pt-16 pb-20 md:px-8 md:pt-24 md:pb-24">
            <Reveal className="mx-auto max-w-5xl text-center">
              <span className="inline-block rounded-control bg-blue-tint px-2.5 py-1 text-sm font-medium text-blue-ink">{PRICING_INTRO.tag}</span>
              <h1 id="pricing-title" className="mt-6 text-4xl leading-[1.05] font-semibold tracking-[-0.04em] text-balance md:text-6xl">
                {PRICING_INTRO.title}
                <span className="block text-text-2">{PRICING_INTRO.sub}</span>
              </h1>
              <p className="mt-5 text-text-2">{PRICING_INTRO.text}</p>
            </Reveal>

            {/* A row of four from 1024 px per group. From 1280 px they take 70% of the screen, leaving
                15% free each side; on smaller laptops a little more, so four still fit. */}
            <PlanGroup id="available" title={PRICING_GROUPS.live.title} text={PRICING_GROUPS.live.text} plans={LIVE} className="mt-14 md:mt-20" />
            <PlanGroup id="coming-soon" title={PRICING_GROUPS.soon.title} text={PRICING_GROUPS.soon.text} plans={SOON} className="mt-16 md:mt-20" />

            <CompareTable />

            <p className="mt-8 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-center text-sm text-text-2">
              <span className="max-w-2xl">{LIMITS_INTRO.text}</span>
              <a href="#limits" className="a-colors font-medium text-blue-ink hover:underline focus-visible:outline-2 focus-visible:outline-blue">
                What happens at the limit →
              </a>
            </p>
          </div>
        </section>

        <UsageLimits />

        <section aria-labelledby="pricing-cta-title" className="px-4 pb-16 md:pb-24">
          <div className="price-cta relative mx-auto max-w-6xl overflow-hidden rounded-[24px] border-[0.5px] border-line-3 px-6 py-12 text-center md:px-12 md:py-16">
            <h2 id="pricing-cta-title" className="text-3xl font-semibold tracking-[-0.03em] md:text-4xl">{PRICING_CTA.title}</h2>
            <p className="mt-3 text-text-2">{PRICING_CTA.text}</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <a href="/demo" className={buttonClasses({ variant: 'brand' })}>{PRICING_CTA.primary} ↗</a>
              <a href="/subscriptions#how" className={buttonClasses({ variant: 'secondary' })}>{PRICING_CTA.secondary}</a>
            </div>
          </div>
        </section>
      </main>
      <Footer />
      <SiteAssistant />
    </div>
  )
}

/** One group of plan cards ("Available now" or "Coming soon") under its own heading. */
function PlanGroup({ id, title, text, plans, className }) {
  return (
    <div aria-labelledby={`${id}-title`} role="group" className={cx('mx-auto lg:w-[88vw] xl:w-[70vw]', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 id={`${id}-title`} className="text-2xl font-semibold tracking-[-0.02em] md:text-3xl">{title}</h2>
        <p className="text-sm text-text-2">{text}</p>
      </div>
      <ul className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {plans.map((plan, i) => (
          <PlanCard key={plan.code} plan={plan} index={i} tint={TINT[i % TINT.length]} />
        ))}
      </ul>
    </div>
  )
}

function PlanCard({ plan, index, tint }) {
  const info = PRICING[plan.code]
  const monthly = Object.entries(plan.allowances).map(([key, n]) => `${n} ${ALLOWANCE_LABELS[key][n === 1 ? 0 : 1]}`)

  return (
    <Reveal
      as="li"
      index={index}
      id={`plan-${plan.code}`}
      className="relative flex scroll-mt-24 flex-col overflow-hidden rounded-[20px] border-[0.5px] border-line-3 bg-page shadow-[0_18px_40px_-30px_rgb(16_17_18/0.25)]"
    >
      <div aria-hidden="true" className={cx('price-wash pointer-events-none absolute inset-x-0 top-0 h-64', tint)} />
      {info.featured && (
        <span className="absolute top-2.5 right-3 rounded-[6px] bg-navy px-2 py-0.5 text-[11px] font-medium text-white">{info.tag[0]}</span>
      )}

      <div className="relative flex flex-1 flex-col p-5 pt-8">
        {/* Room for two lines, so prices line up across a row. */}
        <h3 className="text-center text-base font-semibold tracking-[-0.01em] md:min-h-12">{plan.name}</h3>
        <PlanStatus plan={plan} className="mt-2 justify-center" />
        <p className="mt-4 text-xs text-text-2">Monthly</p>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-1.5">
          <span className="text-3xl font-semibold tracking-[-0.03em] text-text-strong">{formatCad(plan.monthlyCents)}</span>
          <span className="text-sm text-text">per month</span>
        </p>
        <p className="mt-1 text-sm text-text-2 lg:min-h-10">{setupText(plan)}</p>
        <p className="mt-4 min-h-10 text-sm text-text">{info.pitch}</p>
        <p className="sr-only">Monthly allowance: {plan.limitsText}</p>

        {/* A plan available now can be requested straight away (/signup); every plan offers a demo. */}
        {!plan.comingSoon && (
          <a
            href={`/signup?plan=${plan.code}`}
            aria-label={`Choose this plan: ${plan.name}`}
            className={buttonClasses({ variant: 'brand', className: 'mt-5 w-full justify-center rounded-[10px]' })}
          >
            Choose this plan
          </a>
        )}
        <a
          href={`/demo?package=${plan.code}`}
          aria-label={`Request a demo of ${plan.name}`}
          className={buttonClasses({ variant: 'secondary', className: cx('w-full justify-center rounded-[10px]', plan.comingSoon ? 'mt-5' : 'mt-2') })}
        >
          Request a demo
        </a>

        <hr className="my-5 border-line-3" />

        <p className="text-sm font-medium text-text-strong">What’s included</p>
        <ul className="mt-3 space-y-2 text-[13px] text-text">
          {[...monthly, ...info.points].map((item) => (
            <li key={item} className="flex items-start gap-2.5">
              <Check /> {item}
            </li>
          ))}
        </ul>
      </div>
    </Reveal>
  )
}

// Allowance rows: every allowance any plan has, in the label order of ALLOWANCE_LABELS.
const ALLOWANCE_ROWS = Object.keys(ALLOWANCE_LABELS).filter((key) => PLANS.some((p) => key in p.allowances))
const FEATURED = PLANS.find((p) => PRICING[p.code].featured)?.code
const capitalize = (s) => s[0].toUpperCase() + s.slice(1)

function Yes() {
  return (
    <>
      <svg aria-hidden="true" viewBox="0 0 16 16" className="mx-auto size-4 text-assigned-ink">
        <path d="M3 8.5 6.5 12 13 4.5" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="sr-only">Included</span>
    </>
  )
}

function No() {
  return (
    <>
      <span aria-hidden="true" className="text-muted-2">—</span>
      <span className="sr-only">Not included</span>
    </>
  )
}

/** All eight plans side by side. Scrolls sideways on narrow screens with the row labels kept in view. */
function CompareTable() {
  const cell = (code) => cx('px-3 py-3 text-center', code === FEATURED && 'bg-assigned-bg/40')
  const label = 'sticky left-0 z-10 bg-page px-4 py-3 text-left font-normal text-text'

  const group = (title) => (
    <tr>
      <th colSpan={ORDERED.length + 1} scope="colgroup" className="bg-soft px-4 py-2.5 text-left text-xs font-semibold tracking-wide text-text-2 uppercase">
        <span className="sticky left-4">{title}</span>
      </th>
    </tr>
  )

  return (
    <Reveal id="compare" className="mx-auto mt-20 scroll-mt-24 lg:w-[88vw] xl:w-[70vw]">
      <div className="text-center">
        <h2 id="compare-title" className="text-3xl font-semibold tracking-[-0.03em] md:text-4xl">{COMPARE.title}</h2>
        <p className="mt-3 text-text-2">{COMPARE.text}</p>
      </div>

      <div className="mt-10 overflow-x-auto rounded-[20px] border-[0.5px] border-line-3 bg-page shadow-[0_18px_40px_-30px_rgb(16_17_18/0.25)]">
        <table aria-labelledby="compare-title" className="w-full min-w-[60rem] border-collapse text-sm">
          <thead>
            <tr className="border-b-[0.5px] border-line-3">
              <th scope="col" className="sticky left-0 z-10 w-[17%] bg-page px-4 py-4 text-left font-medium text-text-2">Plan</th>
              {ORDERED.map((p) => (
                <th key={p.code} scope="col" className={cx(cell(p.code), 'align-bottom font-semibold text-text-strong')}>
                  {p.code === FEATURED && <span className="mb-1.5 block text-[10px] font-medium text-assigned-ink">{PRICING[p.code].tag[0]}</span>}
                  {p.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="[&>tr+tr]:border-t-[0.5px] [&>tr+tr]:border-line-3">
            {group('Price')}
            <tr>
              <th scope="row" className={label}>Monthly</th>
              {ORDERED.map((p) => (
                <td key={p.code} className={cx(cell(p.code), 'text-base font-semibold text-text-strong')}>{formatCad(p.monthlyCents)}</td>
              ))}
            </tr>
            <tr>
              <th scope="row" className={label}>Setup</th>
              {ORDERED.map((p) => (
                <td key={p.code} className={cx(cell(p.code), 'text-text-2')}>{setupText(p)}</td>
              ))}
            </tr>

            {group('Each month')}
            {ALLOWANCE_ROWS.map((key) => (
              <tr key={key}>
                <th scope="row" className={label}>{capitalize(ALLOWANCE_LABELS[key][1])}</th>
                {ORDERED.map((p) => (
                  <td key={p.code} className={cx(cell(p.code), 'font-mono text-text-strong')}>{key in p.allowances ? p.allowances[key] : <No />}</td>
                ))}
              </tr>
            ))}

            {group('What it does')}
            {COMPARE.features.map(([name, codes]) => (
              <tr key={name}>
                <th scope="row" className={label}>{name}</th>
                {ORDERED.map((p) => (
                  <td key={p.code} className={cell(p.code)}>{codes.includes(p.code) ? <Yes /> : <No />}</td>
                ))}
              </tr>
            ))}
            <tr>
              <th scope="row" className={label}>{COMPARE.every}</th>
              {ORDERED.map((p) => (
                <td key={p.code} className={cell(p.code)}><Yes /></td>
              ))}
            </tr>

            <tr>
              <th scope="row" className={cx(label, 'py-4')}><span className="sr-only">Request a demo</span></th>
              {ORDERED.map((p) => (
                <td key={p.code} className={cx(cell(p.code), 'py-4')}>
                  <a
                    href={`/demo?package=${p.code}`}
                    aria-label={`Request a demo of ${p.name} (from the comparison)`}
                    className="a-colors inline-flex min-h-9 items-center rounded-[8px] border border-line-2 bg-page px-3 text-xs font-medium whitespace-nowrap hover:bg-soft-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
                  >
                    Request
                  </a>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </Reveal>
  )
}
