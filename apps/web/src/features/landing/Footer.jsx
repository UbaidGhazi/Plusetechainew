import { BRAND, FOOTER } from './content.js'

const LINKS = [
  { href: '#packages', label: 'Packages' },
  { href: '#limits', label: 'Usage limits' },
  { href: '#how', label: 'How it works' },
  { href: '#demo', label: 'Request a demo' },
]

export function Footer() {
  return (
    <footer className="bg-dark-1 px-4 py-10 text-white">
      <div className="mx-auto grid max-w-6xl gap-8 md:grid-cols-3">
        <div>
          <p className="font-display text-lg font-semibold">{BRAND}</p>
          <p className="mt-2 text-sm text-muted-2">{FOOTER.contact}</p>
        </div>
        <nav aria-label="Footer">
          <ul className="space-y-1">
            {LINKS.map((l) => (
              <li key={l.href}>
                <a href={l.href} className="a-colors inline-flex min-h-11 items-center text-sm text-white hover:text-muted-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div id="privacy">
          <h2 className="font-display text-sm font-semibold text-white">Privacy</h2>
          <p className="mt-2 text-sm text-muted-2">{FOOTER.privacy}</p>
        </div>
      </div>
      <p className="mx-auto mt-10 max-w-6xl text-xs text-muted-2">© 2026 {BRAND}. Prices in CAD, before tax.</p>
    </footer>
  )
}
