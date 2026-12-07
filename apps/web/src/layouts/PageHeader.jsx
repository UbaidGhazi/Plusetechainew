import { cx } from '../lib/cx.js'

// Pastel header card for each dashboard page; each section has its own wash (price-* in
// index.css): Leads blue, Usage cyan, Tenants peach, Activity lilac.
export function PageHeader({ id, title, eyebrow, description, tint = 'price-blue', actions, children }) {
  return (
    <div className={cx('dash-hero a-reveal rounded-[18px] px-5 py-6 md:px-7 md:py-7', tint)}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          {eyebrow && <p className="text-xs font-semibold tracking-wide text-text-2 uppercase">{eyebrow}</p>}
          <h1 id={id} className="mt-1 font-display text-2xl font-semibold text-text-strong md:text-3xl">
            {title}
          </h1>
          {description && <p className="mt-2 max-w-prose text-sm text-text-2">{description}</p>}
          {children}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </div>
  )
}
