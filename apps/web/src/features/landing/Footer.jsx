import { BRAND_BY, BRAND_FULL } from '../../components/BrandLogo.jsx'
import { BRAND, FOOTER } from './content.js'

// Premium navy footer (#071B33, landing premium pass 20 Dec 2026): white and soft grey text.

// Full paths, so the footer works on every page; on the landing page they just scroll.
const LINKS = [
  { href: '/pricing', label: 'Pricing' },
  { href: '/assistants', label: 'All assistants' },
  { href: '/growthos', label: 'GrowthOS' },
  { href: '/subscriptions#how', label: 'How it works' },
  { href: '/demos', label: 'Demos' },
  { href: '/trust#support', label: 'Support' },
  { href: '/trust#billing', label: 'Billing and cancellation' },
  { href: '/subscriptions#faq', label: 'FAQ' },
  { href: '/complaint', label: 'Complaints' },
  { href: '/demo', label: 'Request a demo' },
  { href: '/login', label: 'Sign in' },
]
const DEMO = '/demo'

/**
 * Dark footer: a large thin call to action, the Deskavo name, then the links in spaced capitals.
 * A soft sky-blue glow rises from the bottom of the navy (.foot-sky).
 */
export function Footer() {
  return (
    <footer className="foot-navy px-5 pt-16 pb-28 text-white sm:pb-10 md:px-10 md:pt-24">
      <div className="mx-auto max-w-7xl">
        <div className="flex flex-col gap-14 lg:flex-row lg:items-end lg:justify-between lg:gap-10">
          <a
            href={DEMO}
            className="foot-big inline-block text-5xl leading-[1.08] font-extralight uppercase focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white sm:text-6xl xl:text-7xl"
          >
            {FOOTER.big.map((line, i) => (
              <span key={line} className="block">
                {line}
                {i === FOOTER.big.length - 1 && (
                  <span aria-hidden="true" className="foot-arrow ml-4 inline-block">
                    →
                  </span>
                )}
              </span>
            ))}
          </a>
          <div aria-hidden="true">
            <p className="brand-word brand-word-light text-[19vw] md:text-[14vw] lg:text-[8.5rem] xl:text-[10.5rem]">{BRAND}</p>
            <p className="mt-3 text-lg font-medium text-white/75 md:mt-5 md:text-2xl lg:text-right">{BRAND_BY}</p>
          </div>
        </div>

        <nav aria-label="Footer" className="mt-14 border-t border-white/10 pt-6 md:mt-20">
          <ul className="grid grid-cols-2 gap-x-6 md:flex md:flex-wrap md:justify-between md:gap-x-8">
            {LINKS.map((l) => (
              <li key={l.href}>
                <a
                  href={l.href}
                  className="a-colors inline-flex min-h-11 items-center text-xs tracking-[0.28em] text-white/60 uppercase hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        {/* Copyright line. The privacy policy stays one small link away: the site collects contact
            details (forms, chat), so it must stay easy to reach. */}
        <p className="mt-10 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/60">
          <span>© 2026 {BRAND_FULL}. Prices in CAD, before tax.</span>
          <span aria-hidden="true" className="text-white/25">·</span>
          <a href="/trust#your-data" className="a-colors underline-offset-4 hover:text-white hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
            Privacy
          </a>
        </p>
      </div>
    </footer>
  )
}
