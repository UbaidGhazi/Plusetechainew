import { cx } from '../../lib/cx.js'

/** The always-visible label on every demo page: this is sample data, nothing real happens. */
export function SampleBanner({ children, className }) {
  return (
    <p role="note" className={cx('flex items-center gap-2.5 rounded-[14px] border-[0.5px] border-due-ink/30 bg-due-bg px-4 py-3 text-sm font-semibold text-due-ink', className)}>
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0">
        <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path d="M8 4.8v3.6M8 10.8v.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      {children}
    </p>
  )
}
