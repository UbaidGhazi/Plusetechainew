import { cx } from '../lib/cx.js'

// Thin line icons (16 px grid) shared by the landing page's example dashboard and the real business
// overview, so both look the same. Decorative: a label is always written beside them.

export function LineIcon({ d, className = 'size-4' }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className={cx('shrink-0 text-text-2', className)}>
      <path d={d} stroke="currentColor" strokeWidth="1.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
