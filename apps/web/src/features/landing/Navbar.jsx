import { useEffect, useRef, useState } from 'react'
import * as Menu from '@radix-ui/react-dropdown-menu'
import { SOLUTIONS, planByCode } from '@pulse/shared'
import { cx } from '../../lib/cx.js'
import { buttonClasses } from '../../components/ui/buttonStyles.js'
import { BrandLogo, BRAND_NAME } from '../../components/BrandLogo.jsx'
import { SOLUTION_COPY } from './content.js'

// Full paths, so the bar works on /pricing too; on the landing page they just scroll.
// Website review: logo, Products, Pricing, Demos, Sign in (Usage limits and How it works are in the footer).
const LINKS = [
  { href: '/pricing', label: 'Pricing' },
  { href: '/subscriptions#demos', label: 'Demos' },
]
// After the three products with their own pages: the full list of eight, and the Solutions overview.
const MORE_PRODUCT_LINKS = [
  { href: '/subscriptions#agents', label: 'All eight assistants' },
  { href: '/solutions', label: 'All solutions' },
]
const DEMO = '/subscriptions#demo'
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

/** Navbar button: Sign in and Request a demo look the same (dark pill, arrow that nudges). */
function NavButton({ href, children, className, onClick }) {
  return (
    <a
      href={href}
      onClick={onClick}
      className={cx(
        'nav-cta inline-flex min-h-11 items-center gap-2 rounded-pill px-5 text-sm font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue',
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

export function Logo({ className, href = '#top' }) {
  return (
    <a href={href} aria-label={BRAND_NAME} className={cx('inline-flex min-h-11 items-center', className)}>
      <BrandLogo />
    </a>
  )
}

// Sticky white bar; a shadow fades in once the page scrolls. Below 1024 px the links move into a
// menu that slides in (a-menu), closes on Escape or link click, and returns focus to its button.
export function Navbar() {
  const [scrolled, setScrolled] = useState(false)
  const [open, setOpen] = useState(false)
  const buttonRef = useRef(null)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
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
      className={cx(
        'nav-smooth sticky top-0 z-30 border-b-[0.5px]',
        scrolled
          ? 'border-line-2 bg-page/70 shadow-[0_8px_24px_-16px_rgb(16_17_18/0.25)] backdrop-blur-xl backdrop-saturate-150'
          : 'border-transparent bg-page',
      )}
    >
      <nav
        aria-label="Main"
        className={cx('nav-smooth mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 md:px-8', scrolled ? 'py-1' : 'py-3')}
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
          <NavButton href="/login">Sign in</NavButton>
          <NavButton href={DEMO}>Request a demo</NavButton>
        </div>
        <button
          ref={buttonRef}
          type="button"
          aria-expanded={open}
          aria-controls="mobile-menu"
          onClick={() => setOpen((v) => !v)}
          className={buttonClasses({ variant: 'secondary', size: 'icon', className: 'lg:hidden' })}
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
      </nav>
      {open && (
        <div id="mobile-menu" className="a-menu border-t border-line-1 bg-page px-4 pb-4 lg:hidden">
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
              <NavButton href="/login" className="w-full justify-center">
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
