import { useState } from 'react'
import { Link, useParams } from 'react-router'
import * as Accordion from '@radix-ui/react-accordion'
import { planByCode, priceLine, setupText, solutionBySlug } from '@pulse/shared'
import { buttonClasses } from '../components/ui/buttonStyles.js'
import { cx } from '../lib/cx.js'
import { Reveal } from '../features/landing/Reveal.jsx'
import { BRAND_FULL } from '../components/BrandLogo.jsx'
import { ALLOWANCE_LABELS, AT_LIMIT } from '../features/landing/content.js'
import { PRODUCT_LABELS as L, PRODUCTS } from '../features/solutions/content.js'
import { fill } from '../features/solutions/fill.js'
import { useTitle } from '../lib/useTitle.js'
import { usePageMeta } from '../lib/seo.js'
import NotFound from './NotFound.jsx'

// /solutions/:slug: one product page. What it does and never does, limits, how it works,
// setup and training, FAQs and a Request a demo button. Price and allowances come from the
// plans config; wording from features/solutions/content.js. Unknown slugs show Not found.

const TINT = { 'ai-receptionist': 'price-peach', 'website-lead-desk': 'price-blue', 'whatsapp-lead-desk': 'price-lilac' }

export default function Solution() {
  const { slug } = useParams()
  const solution = solutionBySlug(slug)
  const plan = solution && planByCode(solution.planCode)
  useTitle(plan ? `${plan.name} · ${BRAND_FULL}` : `Page not found · ${BRAND_FULL}`)
  usePageMeta(`/solutions/${slug}`) // title, description and preview; nothing for an unknown slug

  if (!plan) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-16">
        <NotFound />
      </div>
    )
  }

  const copy = PRODUCTS[slug]
  const demoHref = '/demos' // the one free demo page
  const requestHref = `/demo?package=${plan.code}`

  return (
    <>
      <section aria-labelledby="product-title" className="price-page relative overflow-hidden">
        <div aria-hidden="true" className={cx('price-wash pointer-events-none absolute inset-x-0 top-0 h-80', TINT[slug])} />
        <div className="relative mx-auto max-w-6xl px-4 pt-10 pb-16 md:px-8 md:pt-16 md:pb-20">
          <Link to="/solutions" className="a-colors inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-text-2 hover:text-text-strong focus-visible:outline-2 focus-visible:outline-blue">
            <span aria-hidden="true">←</span> {L.back}
          </Link>
          <Reveal className="mt-6 max-w-3xl">
            <h1 id="product-title" className="text-4xl leading-[1.05] font-semibold tracking-[-0.04em] text-balance md:text-6xl">{plan.name}</h1>
            <p className="mt-5 text-lg text-text-2 md:text-xl">{copy.lead}</p>
            <p className="mt-6 text-lg font-semibold text-text-strong" data-testid="product-price">{priceLine(plan)}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href={requestHref} className={buttonClasses({ variant: 'brand' })}>{L.requestDemo}</a>
              <Link to={demoHref} className={buttonClasses({ variant: 'secondary' })}>{L.tryDemo}</Link>
            </div>
          </Reveal>
        </div>
      </section>

      <div className="mx-auto max-w-6xl space-y-16 px-4 py-16 md:space-y-24 md:px-8 md:py-20">
        <div className="grid gap-4 md:grid-cols-2">
          <ListCard title={L.does} items={copy.does} icon={<Tick />} />
          <ListCard title={L.never} items={copy.never} icon={<Cross />} tone="never" />
        </div>

        <Limits plan={plan} />

        <section aria-labelledby="how-title">
          <h2 id="how-title" className="text-3xl font-semibold tracking-[-0.03em] md:text-4xl">{L.how}</h2>
          <ol className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {copy.how.map((step, i) => (
              <Reveal as="li" key={step.title} index={i} className="rounded-[20px] border-[0.5px] border-line-2 bg-soft p-5">
                <span aria-hidden="true" className="inline-flex size-8 items-center justify-center rounded-pill bg-navy text-sm font-semibold text-white">{i + 1}</span>
                <h3 className="mt-4 font-semibold text-text-strong">{step.title}</h3>
                <p className="mt-2 text-sm text-text-2">{step.text}</p>
              </Reveal>
            ))}
          </ol>
        </section>

        <section aria-labelledby="services-title">
          <h2 id="services-title" className="text-3xl font-semibold tracking-[-0.03em] md:text-4xl">{L.services}</h2>
          <p className="mt-3 text-text-2">{L.servicesSub}</p>
          <ul className="mt-8 grid gap-4 md:grid-cols-3">
            {copy.services.map((s, i) => (
              <Reveal as="li" key={s.title} index={i} className="rounded-[20px] border-[0.5px] border-line-2 bg-page p-5 shadow-[0_12px_32px_-24px_rgb(60_50_120/0.35)]">
                <h3 className="font-semibold text-text-strong">{s.title}</h3>
                <p className="mt-2 text-sm text-text-2">{fill(s.text, plan)}</p>
              </Reveal>
            ))}
          </ul>
        </section>

        <Faqs faqs={copy.faqs} plan={plan} />

        <section aria-labelledby="product-cta-title" className="price-cta relative overflow-hidden rounded-[24px] border-[0.5px] border-line-3 px-6 py-12 text-center md:px-12 md:py-16">
          <h2 id="product-cta-title" className="text-3xl font-semibold tracking-[-0.03em] md:text-4xl">{L.ctaTitle}</h2>
          <p className="mt-3 text-text-2">{L.ctaText}</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <a href={requestHref} aria-label={`${L.requestDemo} of ${plan.name}`} className={buttonClasses({ variant: 'brand' })}>{L.requestDemo}</a>
            <Link to={demoHref} aria-label={`${L.tryDemo}: ${plan.name}`} className={buttonClasses({ variant: 'secondary' })}>{L.tryDemo}</Link>
          </div>
        </section>
      </div>
    </>
  )
}

function Tick() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="mt-0.5 size-4 shrink-0 text-assigned-ink">
      <path d="M3 8.5 6.5 12 13 4.5" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function Cross() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="mt-0.5 size-4 shrink-0 text-danger">
      <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" />
    </svg>
  )
}

function ListCard({ title, items, icon, tone }) {
  const id = `${tone ?? 'does'}-title`
  return (
    <Reveal as="section" aria-labelledby={id} className={cx('rounded-[20px] border-[0.5px] border-line-2 p-6 md:p-8', tone === 'never' ? 'bg-soft' : 'bg-page shadow-[0_12px_32px_-24px_rgb(60_50_120/0.35)]')}>
      <h2 id={id} className="text-2xl font-semibold tracking-[-0.02em]">{title}</h2>
      <ul className="mt-5 space-y-3 text-text">
        {items.map((item) => (
          <li key={item} className="flex items-start gap-3">
            {icon}
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </Reveal>
  )
}

function Limits({ plan }) {
  const monthly = Object.entries(plan.allowances).map(([key, n]) => `${n.toLocaleString('en-CA')} ${ALLOWANCE_LABELS[key][n === 1 ? 0 : 1]}`)
  return (
    <section aria-labelledby="limits-title">
      <h2 id="limits-title" className="text-3xl font-semibold tracking-[-0.03em] md:text-4xl">{L.limits}</h2>
      <dl className="mt-8 grid gap-4 md:grid-cols-3">
        <div className="rounded-[20px] border-[0.5px] border-line-2 bg-page p-5">
          <dt className="text-sm text-text-2">{L.included}</dt>
          <dd className="mt-2">
            <ul className="space-y-1 font-medium text-text-strong">
              {monthly.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </dd>
        </div>
        <div className="rounded-[20px] border-[0.5px] border-line-2 bg-page p-5">
          <dt className="text-sm text-text-2">{L.atLimit}</dt>
          <dd className="mt-2 font-medium text-text-strong">{AT_LIMIT[plan.code]}</dd>
        </div>
        <div className="rounded-[20px] border-[0.5px] border-line-2 bg-page p-5">
          <dt className="text-sm text-text-2">{L.setup}</dt>
          <dd className="mt-2 font-medium text-text-strong">{setupText(plan)}</dd>
        </div>
      </dl>
    </section>
  )
}

function Faqs({ faqs, plan }) {
  const [open, setOpen] = useState('')
  return (
    <section aria-labelledby="faq-title">
      <h2 id="faq-title" className="text-3xl font-semibold tracking-[-0.03em] md:text-4xl">{L.faq}</h2>
      <Accordion.Root type="single" collapsible value={open} onValueChange={setOpen} className="mt-8 divide-y divide-line-3 rounded-[20px] border-[0.5px] border-line-2 bg-page">
        {faqs.map((f, i) => {
          const value = `faq-${i}`
          return (
            <Accordion.Item key={value} value={value}>
              <Accordion.Header>
                <Accordion.Trigger className="a-colors flex min-h-14 w-full items-center justify-between gap-4 px-5 py-4 text-left font-medium text-text-strong hover:bg-soft focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue">
                  {fill(f.q, plan)}
                  <svg aria-hidden="true" viewBox="0 0 16 16" className={cx('size-4 shrink-0 transition-transform motion-reduce:transition-none', open === value && 'rotate-180')}>
                    <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" />
                  </svg>
                </Accordion.Trigger>
              </Accordion.Header>
              <Accordion.Content className={open === value ? 'a-acc-open' : 'a-acc-close'}>
                <p className="px-5 pb-5 text-text-2">{fill(f.a, plan)}</p>
              </Accordion.Content>
            </Accordion.Item>
          )
        })}
      </Accordion.Root>
    </section>
  )
}
