import { cx } from '../../lib/cx.js'

const VARIANT = {
  primary: 'bg-navy text-white hover:bg-violet active:bg-violet/90',
  // Royal blue: the one main action on public pages (Choose this plan, Request a demo).
  brand: 'bg-blue text-white shadow-[0_8px_20px_-10px_rgb(55_101_235/0.8)] hover:bg-blue-ink active:bg-blue-ink/90',
  secondary: 'bg-page text-text border border-line-2 hover:bg-soft-2 active:bg-line-1',
  danger: 'bg-danger text-white hover:bg-danger/90 active:bg-danger/80',
}

const SIZE = {
  md: 'h-11 px-4 text-sm',
  icon: 'size-11 justify-center',
}

/** Shared by <Button> and links that look like buttons (e.g. "Request a demo" anchors). */
export function buttonClasses({ variant = 'primary', size = 'md', className } = {}) {
  return cx(
    'a-colors inline-flex shrink-0 items-center gap-2 rounded-control font-medium',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue',
    'disabled:cursor-not-allowed disabled:opacity-50',
    VARIANT[variant],
    SIZE[size],
    className,
  )
}
