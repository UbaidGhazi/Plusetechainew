import { GROWTH_OFFERS, formatCad } from '@pulse/shared'
import { GROWTH_CARDS } from '@pulse/shared/siteCopy/growth.js'
import { buttonClasses } from '../../components/ui/buttonStyles.js'
import { ComingSoon } from '../landing/PlanStatus.jsx'
import { cx } from '../../lib/cx.js'

const TINT = { growth_pilot: 'price-blue', growth_managed: 'price-cyan' }

/** The two Business GrowthOS offers, in the pricing page's card style (/growthos and /pricing). */
export function GrowthCards({ className }) {
  return (
    <ul className={cx('grid gap-4 md:grid-cols-2', className)}>
      {GROWTH_OFFERS.map((o) => {
        const c = GROWTH_CARDS[o.code]
        return (
          <li key={o.code} id={`plan-${o.code}`} className="relative flex scroll-mt-24 flex-col overflow-hidden rounded-[20px] border-[0.5px] border-line-3 bg-page p-6 shadow-[0_18px_40px_-30px_rgb(16_17_18/0.25)] md:p-8">
            <div aria-hidden="true" className={cx('price-wash pointer-events-none absolute inset-x-0 top-0 h-64', TINT[o.code])} />
            <div className="relative flex flex-1 flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xl font-semibold tracking-[-0.02em]">{o.name}</h3>
                <ComingSoon />
              </div>
              <p className="mt-6 text-xs text-text-2">{c.billing}</p>
              <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
                <span className="text-4xl font-semibold tracking-[-0.03em] text-text-strong">{formatCad(o.priceCents)}</span>
                <span className="text-sm text-text">{c.unit}</span>
              </p>
              <p className="mt-1 text-sm text-text-2">{c.under}</p>
              <p className="mt-4 text-[0.9375rem] leading-[1.55] text-text md:min-h-12">{c.pitch}</p>
              <a href={`/demo?package=${o.code}`} aria-label={`${c.cta}: ${o.name}`} className={buttonClasses({ variant: 'brand', className: 'mt-5' })}>{c.cta}</a>
              <hr className="my-6 border-line-3" />
              <p className="text-sm font-medium text-text-strong">What’s included</p>
              <ul className="mt-3 space-y-2 text-sm text-text">
                {c.points.map((p) => (
                  <li key={p} className="flex items-start gap-2.5">
                    <svg aria-hidden="true" viewBox="0 0 16 16" className="mt-0.5 size-4 shrink-0 text-text-strong">
                      <path d="M3 8.5 6.5 12 13 4.5" stroke="currentColor" strokeWidth="1.3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    {p}
                  </li>
                ))}
              </ul>
              {c.extra && (
                <div className="mt-4 rounded-[14px] bg-mint px-4 py-3">
                  <p className="text-sm font-semibold text-booked-ink">{c.extra.title}</p>
                  <p className="mt-1 text-[13px] leading-[1.5] text-text">{c.extra.text}</p>
                </div>
              )}
              <p className="mt-auto pt-6 text-xs leading-[1.6] text-text-2">{c.note}</p>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
