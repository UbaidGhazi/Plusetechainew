import { useEffect } from 'react'
import { PLANS, formatCad, setupText } from '@pulse/shared'
import { buttonClasses } from '../components/ui/buttonStyles.js'
import { cx } from '../lib/cx.js'
import { Navbar } from '../features/landing/Navbar.jsx'
import { GrowthCards } from '../features/growth/GrowthCards.jsx'
import { Footer } from '../features/landing/Footer.jsx'
import { SiteAssistant } from '../features/assistant/SiteAssistant.jsx'
import { Reveal } from '../features/landing/Reveal.jsx'
import { PlanStatus } from '../features/landing/PlanStatus.jsx'
import { usePageMeta } from '../lib/seo.js'
import { GROWTH } from '@pulse/shared/siteCopy/growth.js'
import { ALLOWANCE_LABELS, PRICING, PRICING_CTA, PRICING_GROUPS, PRICING_INTRO } from '../features/landing/content.js'

// /pricing: the four plans available now first, then the four coming soon in their own group
// (website review, 17 Dec 2026); no comparison or limits table (removed 17 Dec 2026). Cards are 4 across from 1024 px, 2 on tablets, 1 on phones. Each
// card has a soft pastel wash at the top, then the price, the buttons and what is included. Only a
// plan available now can be chosen (royal blue button); every plan offers a demo. Prices, setup and
// allowances come from packages/shared/plans.js; wording from content.js.

const LIVE = PLANS.filter((p) => !p.comingSoon)
const SOON = PLANS.filter((p) => p.comingSoon)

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
  // Arriving from another page with a plan in the link (/pricing#plan-…): jump there once rendered.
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
        <section aria-labelledby="pricing-title" className="price-page relative -mt-17 overflow-hidden pt-17">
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

          </div>
        </section>

        {/* Business GrowthOS: a separate service, so it never sits among the monthly plans. */}
        <section id="growthos" aria-labelledby="pricing-growth-title" className="scroll-mt-24 px-4 pb-20 md:px-8 md:pb-24">
          <div className="mx-auto max-w-5xl">
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
              <h2 id="pricing-growth-title" className="text-2xl font-semibold tracking-[-0.02em] md:text-3xl">{GROWTH.name}</h2>
              <a href="/growthos" className="inline-flex min-h-11 items-center text-sm font-medium text-blue-ink underline-offset-4 hover:underline">How it works</a>
            </div>
            <p className="mt-1 text-text-2">{GROWTH.banner.text}</p>
            <GrowthCards className="mt-6" />
          </div>
        </section>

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
            className={buttonClasses({ variant: 'brand', className: 'mt-5 w-full justify-center' })}
          >
            Choose this plan
          </a>
        )}
        <a
          href={`/demo?package=${plan.code}`}
          aria-label={`Request a demo of ${plan.name}`}
          className={buttonClasses({ variant: 'secondary', className: cx('w-full justify-center', plan.comingSoon ? 'mt-5' : 'mt-2') })}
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
