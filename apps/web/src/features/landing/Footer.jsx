import { BRAND, FOOTER } from './content.js'

// Full paths, so the footer works on every page; on the landing page they just scroll.
const LINKS = [
  { href: '/pricing', label: 'Pricing' },
  { href: '/pricing#limits', label: 'Usage limits' },
  { href: '/subscriptions#how', label: 'How it works' },
  { href: '/demos', label: 'Demos' },
  { href: '/trust#your-data', label: 'Privacy and data' },
  { href: '/trust#support', label: 'Support' },
  { href: '/trust#billing', label: 'Billing and cancellation' },
  { href: '/subscriptions#faq', label: 'FAQ' },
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
    <footer className="cta-dark foot-sky px-5 pt-16 pb-28 text-white sm:pb-10 md:px-10 md:pt-24">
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
          <p aria-hidden="true" className="brand-word brand-word-light text-[19vw] md:text-[14vw] lg:text-[8.5rem] xl:text-[10.5rem]">
            {BRAND}
          </p>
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

        <div className="mt-10 grid gap-6 text-sm text-white/60 md:grid-cols-[1fr_1.4fr]">
          <div>
            <p>{FOOTER.contact}</p>
            <p className="mt-2 text-xs">© 2026 {BRAND}. Prices in CAD, before tax.</p>
          </div>
          <div id="privacy">
            <h2 className="text-xs font-medium tracking-[0.28em] text-white uppercase">Privacy</h2>
            <p className="mt-2">{FOOTER.privacy}</p>
          </div>
        </div>
      </div>
    </footer>
  )
}
