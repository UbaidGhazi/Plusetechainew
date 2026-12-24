import { useEffect } from 'react'
import { Navbar } from '../features/landing/Navbar.jsx'
import { Hero } from '../features/landing/Hero.jsx'
import { AgentsSection } from '../features/landing/AgentsSection.jsx'
import { BusinessesSection } from '../features/landing/BusinessesSection.jsx'
import { HowItWorks } from '../features/landing/HowItWorks.jsx'
import { GrowthBanner } from '../features/growth/GrowthBanner.jsx'
import { FaqSection } from '../features/landing/FaqSection.jsx'
import { IndustriesSection } from '../features/landing/IndustriesSection.jsx'
import { Footer } from '../features/landing/Footer.jsx'
import { SiteAssistant } from '../features/assistant/SiteAssistant.jsx'
import { DemoCta } from '../features/landing/DemoCta.jsx'
import { WhySection } from '../features/landing/WhySection.jsx'
import { GrowthSection } from '../features/landing/GrowthSection.jsx'
import { usePageMeta } from '../lib/seo.js'

/** /subscriptions: the public landing page (spec 6, 9). Staging only until Pulse approves launch. */
export default function Subscriptions() {
  usePageMeta('/subscriptions')
  // Arriving from another page with a section in the link (/subscriptions#how from /pricing):
  // jump there once the page has rendered. Links shared before the demo form, the demos and
  // Trust and support had their own pages forward there.
  useEffect(() => {
    const id = window.location.hash.slice(1)
    const moved = { demo: '/demo', demos: '/demos', trust: '/trust', 'your-data': '/trust#your-data', support: '/trust#support', billing: '/trust#billing', plans: '/pricing' }
    if (moved[id]) {
      const [path, section] = moved[id].split('#')
      window.location.replace(`${path}${window.location.search}${section ? `#${section}` : ''}`)
    } else if (id) document.getElementById(id)?.scrollIntoView()
  }, [])

  return (
    <div id="top" className="min-h-dvh bg-page">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-control focus:bg-page focus:px-4 focus:py-3 focus:outline-2 focus:outline-blue">
        Skip to main content
      </a>
      <Navbar />
      <main id="main">
        <Hero />
        {/* Page order from the website review (09 Dec 2026): hero, how it works, the eight assistants,
            the multi-business dashboard, industries, FAQ, final call to action. Why Deskavo, the
            growth stats sit between them. The demos, the plan comparison and Trust and support have
            their own pages (16 Dec 2026), reached from the navbar and footer. Sections scroll
            normally: nothing pins or slides over another (the promise quote went on 16 Dec 2026). */}
        <HowItWorks />
        <AgentsSection />
        {/* Soft bands where neighbouring sections' colours differ, so the page flows as one
            (decoration only). The others already meet in the same colour. */}
        <div aria-hidden="true" className="seam seam-soft-cream" />
        <BusinessesSection />
        <GrowthSection />
        <IndustriesSection />
        <WhySection />
        <GrowthBanner />
        <FaqSection />
        <DemoCta />
      </main>
      <div className="foot-navy relative z-10">
        <Footer />
      </div>
      <SiteAssistant />
    </div>
  )
}
