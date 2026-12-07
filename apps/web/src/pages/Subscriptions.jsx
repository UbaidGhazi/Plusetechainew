import { useEffect } from 'react'
import { Navbar } from '../features/landing/Navbar.jsx'
import { Hero } from '../features/landing/Hero.jsx'
import { AgentsSection } from '../features/landing/AgentsSection.jsx'
import { BusinessesSection } from '../features/landing/BusinessesSection.jsx'
import { HowItWorks } from '../features/landing/HowItWorks.jsx'
import { Footer } from '../features/landing/Footer.jsx'
import { SiteAssistant } from '../features/assistant/SiteAssistant.jsx'
import { DemoCta } from '../features/landing/DemoCta.jsx'
import { WhySection } from '../features/landing/WhySection.jsx'
import { PromiseSection } from '../features/landing/PromiseSection.jsx'
import { GrowthSection } from '../features/landing/GrowthSection.jsx'

/** /subscriptions: the public landing page (spec 6, 9). Staging only until Pulse approves launch. */
export default function Subscriptions() {
  // Arriving from another page with a section in the link (/subscriptions#how from /pricing):
  // jump there once the page has rendered. #demo opens the demo request form (DemoCta).
  useEffect(() => {
    const id = window.location.hash.slice(1)
    if (id && id !== 'demo') document.getElementById(id)?.scrollIntoView()
  }, [])

  return (
    <div id="top" className="min-h-dvh bg-page">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-control focus:bg-page focus:px-4 focus:py-3 focus:outline-2 focus:outline-blue">
        Skip to main content
      </a>
      <Navbar />
      <main id="main">
        <Hero />
        {/* Everything after the hero slides up over it (see .hero-cover in index.css). */}
        <div className="hero-cover">
          <AgentsSection />
          <BusinessesSection />
          <WhySection />
          {/* The rest rides up over Why Deskavo the same way (.why-cover in index.css). */}
          <div className="why-cover">
            <PromiseSection />
            <GrowthSection />
            <HowItWorks />
            <DemoCta />
          </div>
        </div>
      </main>
      <div className="cta-dark relative z-10">
        <Footer />
      </div>
      <SiteAssistant />
    </div>
  )
}
