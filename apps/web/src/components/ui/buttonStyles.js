import { cx } from '../../lib/cx.js'

// One button shape across the site and the dashboards, taken from the navbar's pill button
// (landing premium pass, 20 Dec 2026): fully rounded, 44 px tall, 20 px side padding, medium
// weight, a 1 px lift on hover, a ring on keyboard focus, dimmed when disabled. Colours keep the
// existing order of importance (brand and primary first, secondary as a white outline).
// Simulated third-party screens (WhatsApp, phone) keep their own controls and do not use this.

const VARIANT = {
  primary: 'bg-navy text-white hover:bg-violet active:bg-violet/90',
  // Royal blue: the one main action on public pages (Choose this plan, Request a demo).
  brand: 'bg-blue text-white shadow-[0_8px_20px_-10px_rgb(55_101_235/0.8)] hover:bg-blue-ink active:bg-blue-ink/90',
  secondary: 'bg-page text-text border border-line-2 hover:bg-soft-2 active:bg-line-1',
  danger: 'bg-danger text-white hover:bg-danger/90 active:bg-danger/80',
}

const SIZE = {
  md: 'min-h-11 px-5 text-sm',
  icon: 'size-11 justify-center',
}

/** Shared by <Button> and links that look like buttons (e.g. "Request a demo" anchors). */
export function buttonClasses({ variant = 'primary', size = 'md', className } = {}) {
  return cx(
    'btn a-colors inline-flex shrink-0 items-center justify-center gap-2 rounded-pill font-medium whitespace-nowrap',
    'motion-safe:transition-[background-color,color,translate,box-shadow] motion-safe:hover:-translate-y-px motion-safe:active:translate-y-0',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue',
    'disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
    VARIANT[variant],
    SIZE[size],
    className,
  )
}
