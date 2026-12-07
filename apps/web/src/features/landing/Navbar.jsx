import { useEffect, useRef, useState } from 'react'
import { cx } from '../../lib/cx.js'
import { buttonClasses } from '../../components/ui/buttonStyles.js'
import { BrandLogo, BRAND_NAME } from '../../components/BrandLogo.jsx'

// Full paths, so the bar works on /pricing too; on the landing page they just scroll.
const LINKS = [
  { href: '/pricing', label: 'Pricing' },
  { href: '/subscriptions#limits', label: 'Usage limits' },
  { href: '/subscriptions#how', label: 'How it works' },
]
const DEMO = '/subscriptions#demo'

/** Navbar button: Sign in and Request a demo look the same (dark pill, arrow that nudges). */
function NavButton({ href, children, className, onClick }) {
  return (
    <a
      href={href}
      onClick={onClick}
      className={cx(
        'nav-cta inline-flex min-h-11 items-center gap-2 rounded-pill px-5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue',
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

// Sticky white bar; a shadow fades in once the page scrolls. Below 768 px the links move into a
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
        <ul className="hidden items-center gap-1 md:flex">
          {LINKS.map((l) => (
            <li key={l.href}>
              <a href={l.href} className="a-colors inline-flex min-h-11 items-center rounded-control px-3 text-[15px] text-text hover:text-text-2 focus-visible:outline-2 focus-visible:outline-blue">
                {l.label}
              </a>
            </li>
          ))}
        </ul>
        </div>
        <div className="hidden items-center gap-3 md:flex">
          <NavButton href="/login">Sign in</NavButton>
          <NavButton href={DEMO}>Request a demo</NavButton>
        </div>
        <button
          ref={buttonRef}
          type="button"
          aria-expanded={open}
          aria-controls="mobile-menu"
          onClick={() => setOpen((v) => !v)}
          className={buttonClasses({ variant: 'secondary', size: 'icon', className: 'md:hidden' })}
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
        <div id="mobile-menu" className="a-menu border-t border-line-1 bg-page px-4 pb-4 md:hidden">
          <ul className="flex flex-col gap-1 pt-2">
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
