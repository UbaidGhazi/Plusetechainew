import { cx } from '../../lib/cx.js'

const VARIANT = {
  primary: 'bg-navy text-white hover:bg-violet active:bg-violet/90',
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
