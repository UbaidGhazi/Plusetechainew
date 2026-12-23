import { use } from 'react'
import { cx } from '../lib/cx.js'
import { SectionIcon } from './sectionIcon.js'

// Header card for each dashboard page, in its section's color (sec-* in index.css, set by
// DashboardLayout). `tint` only shows where no section is set.
export function PageHeader({ id, title, eyebrow, description, tint = 'price-blue', actions, children }) {
  const icon = use(SectionIcon)
  return (
    <div className={cx('dash-hero a-reveal rounded-[18px] px-5 py-6 md:px-7 md:py-7', tint)}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 items-start gap-4">
          {icon && (
            <span aria-hidden="true" className="section-icon hidden size-12 shrink-0 place-items-center rounded-[14px] sm:grid">
              <svg viewBox="0 0 20 20" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d={icon} />
              </svg>
            </span>
          )}
          <div className="min-w-0">
            {eyebrow && <p className="text-xs font-semibold tracking-wide text-text-2 uppercase">{eyebrow}</p>}
            <h1 id={id} className="mt-1 font-display text-2xl font-semibold text-text-strong md:text-3xl">
              {title}
            </h1>
            {description && <p className="mt-2 max-w-prose text-sm text-text-2">{description}</p>}
            {children}
          </div>
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  )
}
