import { lazy, Suspense, useRef } from 'react'
import { Navbar } from '../features/landing/Navbar.jsx'
import { Hero } from '../features/landing/Hero.jsx'
import { Packages } from '../features/landing/Packages.jsx'
import { UsageLimits } from '../features/landing/UsageLimits.jsx'
import { HowItWorks } from '../features/landing/HowItWorks.jsx'
import { Footer } from '../features/landing/Footer.jsx'
import { Skeleton } from '../components/ui/Skeleton.jsx'

// The form (React Hook Form + Zod) is below the fold, so it loads after the first paint and
// keeps the landing page's main bundle small (spec 14: LCP under 2.5 s on mobile).
const InquiryForm = lazy(() => import('../features/landing/InquiryForm.jsx').then((m) => ({ default: m.InquiryForm })))

function FormPlaceholder() {
  return (
    <section id="demo" aria-busy="true" className="scroll-mt-16 px-4 py-10 md:py-16">
      <div className="mx-auto max-w-3xl space-y-4 rounded-card border border-line-2 bg-page p-6 md:p-10">
        <span className="sr-only">Loading the demo request form</span>
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    </section>
  )
}

/** /subscriptions: the public landing page (spec 6, 9). Staging only until Pulse approves launch. */
export default function Subscriptions() {
  // A package card's "Request a demo" preselects that package in the form.
  const formRef = useRef(null)

  return (
    <div id="top" className="min-h-dvh bg-page">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-control focus:bg-page focus:px-4 focus:py-3 focus:outline-2 focus:outline-blue">
        Skip to main content
      </a>
      <Navbar />
      <main id="main">
        <Hero />
        <Packages onRequest={(code) => formRef.current?.choosePackage(code)} />
        <UsageLimits />
        <HowItWorks />
        <Suspense fallback={<FormPlaceholder />}>
          <InquiryForm ref={formRef} />
        </Suspense>
      </main>
      <Footer />
    </div>
  )
}
