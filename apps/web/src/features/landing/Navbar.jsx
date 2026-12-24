import { useEffect, useRef, useState } from 'react'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { SOLUTIONS, planByCode } from '@pulse/shared'
import { cx } from '../../lib/cx.js'
import { buttonClasses } from '../../components/ui/buttonStyles.js'
import { BrandLogo, BRAND_FULL } from '../../components/BrandLogo.jsx'
import { SOLUTION_COPY } from './content.js'

// Full paths, so the bar works on /pricing too; on the landing page they just scroll.
// Website review: logo, Products, Pricing, Demos, Trust, Sign in (Usage limits and How it works are in the footer).
const LINKS = [
  { href: '/pricing', label: 'Pricing' },
  { href: '/demos', label: 'Demos' },
  { href: '/trust', label: 'Trust' },
]
// After the three products with their own pages: the full list of eight, and the Solutions overview.
const MORE_PRODUCT_LINKS = [
  { href: '/subscriptions#agents', label: 'All eight assistants' },
  { href: '/solutions', label: 'All solutions' },
]
const DEMO = '/demo'
const SOLUTION_LINKS = SOLUTIONS.map((s) => ({
  href: `/solutions/${s.slug}`,
  label: planByCode(s.planCode).name,
  text: SOLUTION_COPY[s.planCode].menu,
}))
const linkClass =
  'a-colors inline-flex min-h-11 items-center rounded-control px-3 text-[15px] whitespace-nowrap text-text hover:text-text-2 focus-visible:outline-2 focus-visible:outline-blue'

/** Desktop "Products" dropdown (Radix menu): the three products with pages, then the full list and /solutions. */
function SolutionsMenu() {
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger className={cx(linkClass, 'group gap-1 data-[state=open]:text-text-2')}>
        Products
        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 transition-transform duration-200 group-data-[state=open]:rotate-180">
          <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          align="start"
          sideOffset={8}
          className="a-dialog z-40 w-80 rounded-[16px] border-[0.5px] border-line-2 bg-page p-2 shadow-[0_24px_48px_-24px_rgb(16_17_18/0.35)]"
        >
          {SOLUTION_LINKS.map((l) => (
            <Menu.Item key={l.href} asChild>
              <a href={l.href} className="flex min-h-11 flex-col justify-center rounded-[10px] px-3 py-2 outline-none data-[highlighted]:bg-soft-2">
                <span className="text-sm font-semibold text-text-strong">{l.label}</span>
                <span className="text-xs text-text-2">{l.text}</span>
              </a>
            </Menu.Item>
          ))}
          <Menu.Separator className="my-1 h-px bg-line-1" />
          {MORE_PRODUCT_LINKS.map((l) => (
            <Menu.Item key={l.href} asChild>
              <a href={l.href} className="flex min-h-11 items-center rounded-[10px] px-3 text-sm font-medium text-blue-ink outline-none data-[highlighted]:bg-soft-2">
                {l.label} →
              </a>
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  )
}

/**
 * Navbar button, in the hero's button style (15 Dec 2026): Request a demo is the blue pill,
 * Sign in the white one. The arrow nudges on hover.
 */
function NavButton({ href, children, className, onClick, secondary = false }) {
  return (
    <a
      href={href}
      onClick={onClick}
      className={cx(
        'nav-cta inline-flex min-h-11 items-center gap-2 rounded-pill px-5 text-sm font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue',
        secondary ? 'hero-secondary' : 'hero-primary',
        className,
      )}
    >
      {children}
      <svg aria-hidden="true" viewBox="0 0 16 16" className="nav-cta-arrow size-3.5 opacity-80" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" />
      </svg>
    </a>
  )
}

// The logo always leads to the landing page's hero: on the landing page it scrolls up, on every
// other page (pricing, demos, request a demo, trust, products) it opens the landing page.
export function Logo({ className, href }) {
  const onLanding = typeof window !== 'undefined' && window.location.pathname === '/subscriptions'
  href ??= onLanding ? '#top' : '/subscriptions'
  return (
    <a href={href} aria-label={BRAND_FULL} className={cx('inline-flex min-h-11 shrink-0 items-center', className)}>
      <BrandLogo tile />
    </a>
  )
}

// Transparent bar at the top of the page; once the page scrolls a sky-blue glass pill appears
// behind it, without moving anything (website review, 15 Dec 2026). The header keeps one height (h-17) so nothing below
// moves when it changes. Below 1024 px the links move into a
// menu that slides in (a-menu), closes on Escape or link click, and returns focus to its button.
export function Navbar() {
  const [scrolled, setScrolled] = useState(false)
  // What the bar is floating over: "sky" (the hero and How it works) keeps the sky blue glass,
  // anything else (the white and grey sections) gets white glass.
  const [tone, setTone] = useState('sky')
  const [open, setOpen] = useState(false)
  const buttonRef = useRef(null)

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 8)
      const under = document.elementsFromPoint?.(window.innerWidth / 2, 36) ?? []
      const host = under.find((el) => !el.closest('header'))?.closest('[data-nav-tone]')
      setTone(host ? host.dataset.navTone : 'light')
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    if (!open) return
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <header
      className="sticky top-0 z-30 h-17 px-3 pt-2 md:px-6"
    >
      <nav
        aria-label="Main"
        className={cx(
          // Same size and place in both states, so nothing moves: only the glass appears.
          'nav-float mx-auto flex max-w-6xl items-center justify-between gap-4 rounded-pill border py-1.5 pr-1.5 pl-3',
          !scrolled ? 'border-transparent' : tone === 'sky' ? 'nav-glass' : 'nav-glass-white',
        )}
      >
        <div className="flex items-center gap-8">
        <Logo />
        <ul className="hidden items-center gap-1 lg:flex">
          <li>
            <SolutionsMenu />
          </li>
          {LINKS.map((l) => (
            <li key={l.href}>
              <a href={l.href} className={linkClass}>
                {l.label}
              </a>
            </li>
          ))}
        </ul>
        </div>
        <div className="hidden items-center gap-3 lg:flex">
          <NavButton secondary href="/login">Sign in</NavButton>
          <NavButton href={DEMO}>Request a demo</NavButton>
        </div>
        {/* Phones: the demo button stays in the bar, next to the menu button. */}
        <div className="flex items-center gap-2 lg:hidden">
        <NavButton href={DEMO} className="min-h-10 px-4 text-[13px] max-sm:px-3 max-[359px]:hidden max-sm:[&_svg]:hidden">Request a demo</NavButton>
        <button
          ref={buttonRef}
          type="button"
          aria-expanded={open}
          aria-controls="mobile-menu"
          onClick={() => setOpen((v) => !v)}
          className={buttonClasses({ variant: 'secondary', size: 'icon', className: 'rounded-pill' })}
        >
          <span className="sr-only">{open ? 'Close menu' : 'Open menu'}</span>
          <svg aria-hidden="true" viewBox="0 0 20 20" className="size-5">
            {open ? (
              <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.5" />
            ) : (
              <path d="M3 6h14M3 10h14M3 14h14" stroke="currentColor" strokeWidth="1.5" />
            )}
          </svg>
        </button>
        </div>
      </nav>
      {open && (
        <div id="mobile-menu" className="a-menu mx-auto mt-2 max-w-6xl rounded-[20px] border-[0.5px] border-line-2 bg-page px-4 pb-4 shadow-[0_24px_48px_-24px_rgb(16_17_18/0.35)] lg:hidden">
          <ul className="flex flex-col gap-1 pt-2">
            <li>
              <p id="mobile-solutions" className="px-3 pt-2 pb-1 text-xs font-semibold tracking-wide text-text-2 uppercase">
                Products
              </p>
              <ul aria-labelledby="mobile-solutions" className="border-b border-line-1 pb-2">
                {[...SOLUTION_LINKS, ...MORE_PRODUCT_LINKS].map((l) => (
                  <li key={l.href}>
                    <a href={l.href} onClick={() => setOpen(false)} className="a-colors flex min-h-11 items-center rounded-control px-3 text-text hover:bg-soft-2 focus-visible:outline-2 focus-visible:outline-blue">
                      {l.label}
                    </a>
                  </li>
                ))}
              </ul>
            </li>
            {LINKS.map((l) => (
              <li key={l.href}>
                <a href={l.href} onClick={() => setOpen(false)} className="a-colors flex min-h-11 items-center rounded-control px-3 text-text hover:bg-soft-2 focus-visible:outline-2 focus-visible:outline-blue">
                  {l.label}
                </a>
              </li>
            ))}
            <li className="pt-2">
              <NavButton secondary href="/login" className="w-full justify-center">
                Sign in
              </NavButton>
            </li>
            <li>
              <NavButton href={DEMO} onClick={() => setOpen(false)} className="w-full justify-center">
                Request a demo
              </NavButton>
            </li>
          </ul>
        </div>
      )}
    </header>
  )
}
