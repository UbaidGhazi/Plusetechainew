import { useEffect, useRef, useState } from 'react'
import { cx } from '../../lib/cx.js'
import { buttonClasses } from '../../components/ui/buttonStyles.js'
import { BRAND } from './content.js'

const LINKS = [
  { href: '#packages', label: 'Packages' },
  { href: '#limits', label: 'Usage limits' },
  { href: '#how', label: 'How it works' },
]

export function Logo({ className }) {
  return (
    <a href="#top" className={cx('inline-flex min-h-11 items-center gap-2 font-display text-lg font-semibold text-text-strong', className)}>
      <span aria-hidden="true" className="size-2.5 rounded-pill bg-blue" />
      {BRAND}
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
        'sticky top-0 z-30 border-b border-line-1 bg-page transition-shadow duration-200',
        scrolled && 'shadow-[0_8px_24px_-16px_rgb(16_17_18/0.25)]',
      )}
    >
      <nav aria-label="Main" className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-2">
        <Logo />
        <ul className="hidden items-center gap-1 md:flex">
          {LINKS.map((l) => (
            <li key={l.href}>
              <a href={l.href} className="a-colors inline-flex min-h-11 items-center rounded-control px-3 text-sm text-text-2 hover:text-text focus-visible:outline-2 focus-visible:outline-blue">
                {l.label}
              </a>
            </li>
          ))}
          <li className="ml-2">
            <a href="#demo" className={buttonClasses()}>Request a demo</a>
          </li>
        </ul>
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
              <a href="#demo" onClick={() => setOpen(false)} className={buttonClasses({ className: 'w-full justify-center' })}>
                Request a demo
              </a>
            </li>
          </ul>
        </div>
      )}
    </header>
  )
}
