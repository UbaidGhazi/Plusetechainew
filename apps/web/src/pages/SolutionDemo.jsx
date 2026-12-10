import { lazy, Suspense } from 'react'
import { Link, useParams } from 'react-router'
import { planByCode, solutionBySlug } from '@pulse/shared'
import { PageLoading } from '../components/ui/PageLoading.jsx'
import { BRAND } from '../features/landing/content.js'
import { useTitle } from '../lib/useTitle.js'
import { usePageMeta } from '../lib/seo.js'
import NotFound from './NotFound.jsx'

// /solutions/:slug/demo: the free demo for one product, each loaded only when opened.
// Unknown products show Not found.

const DEMOS = {
  'ai-receptionist': {
    Component: lazy(() => import('../features/demos/receptionist/ReceptionistDemo.jsx')),
    title: 'AI Receptionist demo',
    intro: 'Call a sample line shared by two businesses. Pick one on the keypad, ask a question, then leave a callback request and watch it reach that business’s inbox only.',
  },
  'website-lead-desk': {
    Component: lazy(() => import('../features/demos/website/WebsiteDemo.jsx')),
    title: 'Website Lead Desk demo',
    intro: 'Ask the chat on this sample website a question. It answers only from 25 approved FAQs and hands anything else to a person.',
  },
  'whatsapp-lead-desk': {
    Component: lazy(() => import('../features/demos/whatsapp/WhatsAppDemo.jsx')),
    title: 'WhatsApp Lead Desk demo',
    intro: 'Play the customer on the phone, then answer as staff: pick a saved reply, edit it, send it, label the chat and book.',
  },
}

export default function SolutionDemo() {
  const { slug } = useParams()
  const solution = solutionBySlug(slug)
  const demo = solution && DEMOS[slug]
  useTitle(demo ? `${demo.title} · ${BRAND}` : `Page not found · ${BRAND}`)
  usePageMeta(`/solutions/${slug}/demo`)

  if (!demo) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-16">
        <NotFound />
      </div>
    )
  }

  const plan = planByCode(solution.planCode)
  const { Component } = demo
  return (
    <section aria-labelledby="demo-title" className="price-page">
      <div className="mx-auto max-w-6xl px-4 pt-8 pb-16 md:px-8 md:pt-12 md:pb-24">
        <Link to={`/solutions/${slug}`} className="a-colors inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-text-2 hover:text-text-strong focus-visible:outline-2 focus-visible:outline-blue">
          <span aria-hidden="true">←</span> {plan.name}
        </Link>
        <h1 id="demo-title" className="mt-4 text-3xl leading-[1.1] font-semibold tracking-[-0.03em] text-balance md:text-5xl">{demo.title}</h1>
        <p className="mt-3 max-w-3xl text-text-2 md:text-lg">{demo.intro}</p>
        <div className="mt-8">
          <Suspense fallback={<PageLoading />}>
            <Component />
          </Suspense>
        </div>
      </div>
    </section>
  )
}
