import { useState } from 'react'
import { formatCad } from '@pulse/shared'
import { Card } from '../app/parts.jsx'
import { cx } from '../../lib/cx.js'

// Revenue on the admin overview (docs/leads-revenue-agents-plan.md, part 2). What the active
// accounts' plans are worth in C$, not payments received: no card processor is connected yet.
// One series, so one hue and no legend; hover or focus a bar for its value; a table view for
// screen readers and anyone who wants the numbers.

const W = 640
const H = 220
const PAD = { top: 16, right: 8, bottom: 28, left: 56 }
const compact = (cents) => {
  const d = cents / 100
  return d >= 1000 ? `C$${(d / 1000).toFixed(d >= 10_000 ? 0 : 1)}k` : `C$${Math.round(d)}`
}
const periodLabel = (start, unit) => {
  const d = new Date(`${start}T12:00:00`)
  return unit === 'week'
    ? d.toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })
    : d.toLocaleDateString('en-CA', { month: 'short', ...(d.getMonth() === 0 ? { year: '2-digit' } : {}) })
}

function niceMax(v) {
  if (v <= 0) return 10_000 // C$100, so an empty chart still has an axis
  const step = 10 ** Math.floor(Math.log10(v))
  return Math.ceil(v / step) * step
}

function RevenueChart({ points, unit }) {
  const [active, setActive] = useState(null)
  const max = niceMax(Math.max(...points.map((p) => p.mrrCents)))
  const plotW = W - PAD.left - PAD.right
  const plotH = H - PAD.top - PAD.bottom
  const slot = plotW / points.length
  const barW = Math.max(6, Math.min(36, slot - 2 * 2 - 8)) // thin bars, 2px+ surface gap between them
  const y = (v) => PAD.top + plotH - (v / max) * plotH
  const ticks = [0, max / 2, max]
  const hovered = active != null ? points[active] : null

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Monthly recurring revenue, last 12 ${unit}s. Latest: ${formatCad(points.at(-1)?.mrrCents ?? 0)}.`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--color-line-2)" strokeWidth="1" />
            <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-text-2 text-[11px]">
              {compact(t)}
            </text>
          </g>
        ))}
        {points.map((p, i) => {
          const x = PAD.left + i * slot + (slot - barW) / 2
          const h = Math.max(0, y(0) - y(p.mrrCents))
          const r = Math.min(4, h / 2)
          return (
            <g key={p.start}>
              {h > 0 && (
                <path
                  d={`M${x},${y(0)} V${y(0) - h + r} Q${x},${y(0) - h} ${x + r},${y(0) - h} H${x + barW - r} Q${x + barW},${y(0) - h} ${x + barW},${y(0) - h + r} V${y(0)} Z`}
                  fill="var(--color-blue)"
                  opacity={active == null || active === i ? 1 : 0.45}
                />
              )}
              {(i % (unit === 'week' ? 2 : 1) === 0 || i === points.length - 1) && (
                <text x={x + barW / 2} y={H - 8} textAnchor="middle" className="fill-text-2 text-[11px]">
                  {periodLabel(p.start, unit)}
                </text>
              )}
              {/* Hit target: the whole column, bigger than the bar. */}
              <rect
                x={PAD.left + i * slot}
                y={PAD.top}
                width={slot}
                height={plotH}
                fill="transparent"
                tabIndex={0}
                aria-label={`${periodLabel(p.start, unit)}: ${formatCad(p.mrrCents)} a month, ${p.newAccounts} new`}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                className="cursor-default outline-none focus-visible:stroke-blue focus-visible:stroke-2"
              />
            </g>
          )
        })}
        {/* Direct label on the latest bar only. */}
        {points.length > 0 && active == null && (
          <text x={PAD.left + (points.length - 1) * slot + slot / 2} y={y(points.at(-1).mrrCents) - 6} textAnchor="middle" className="fill-text-strong text-[11px] font-semibold">
            {compact(points.at(-1).mrrCents)}
          </text>
        )}
      </svg>
      {hovered && (
        <div
          role="presentation"
          className="pointer-events-none absolute top-0 rounded-control border border-line-2 bg-page px-3 py-2 text-xs shadow-md"
          style={{ left: `${((PAD.left + active * slot + slot / 2) / W) * 100}%`, transform: 'translateX(-50%)' }}
        >
          <p className="font-medium text-text-strong">{unit === 'week' ? `Week of ${periodLabel(hovered.start, 'week')}` : periodLabel(hovered.start, 'month')}</p>
          <p className="text-text">{formatCad(hovered.mrrCents)} a month</p>
          <p className="text-text-2">{hovered.newAccounts} new {hovered.newAccounts === 1 ? 'account' : 'accounts'}</p>
        </div>
      )}
    </div>
  )
}

export function Revenue({ revenue }) {
  const [unit, setUnit] = useState('month')
  if (!revenue) return null
  const points = unit === 'week' ? revenue.weekly : revenue.monthly
  const tiles = [
    { label: 'Monthly recurring revenue', value: formatCad(revenue.mrrCents) },
    { label: 'Setup fees this month', value: formatCad(revenue.setupFeesThisMonthCents) },
    { label: 'Paying businesses', value: revenue.payingBusinesses },
    { label: 'New accounts this month', value: revenue.newThisMonth },
  ]
  return (
    <section aria-labelledby="revenue-title" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 id="revenue-title" className="font-display text-lg font-semibold text-text-strong">
          Revenue
        </h2>
        <p className="text-xs text-text-2">Plan value from active accounts, in C$. Not payments received.</p>
      </div>
      <ul aria-label="Revenue summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <li key={t.label} className="dash-card rounded-[14px] p-4">
            <span className="block text-sm font-medium text-text-2">{t.label}</span>
            <span className="mt-1 block font-display text-2xl font-semibold text-text-strong">{t.value}</span>
          </li>
        ))}
      </ul>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card
          title="Monthly recurring revenue"
          className="lg:col-span-2"
          actions={
            <div role="group" aria-label="Chart period" className="flex rounded-pill border border-line-2 p-0.5">
              {[
                ['week', 'Weekly'],
                ['month', 'Monthly'],
              ].map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={unit === k}
                  onClick={() => setUnit(k)}
                  className={cx(
                    'a-colors min-h-8 rounded-pill px-3 text-xs font-medium focus-visible:outline-2 focus-visible:outline-blue',
                    unit === k ? 'bg-blue text-white' : 'text-text-2 hover:text-text',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          }
        >
          <RevenueChart points={points} unit={unit} />
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-text-2">Show as a table</summary>
            <table className="mt-2 w-full text-left text-sm">
              <caption className="sr-only">Monthly recurring revenue by {unit}</caption>
              <thead>
                <tr className="text-text-2">
                  <th className="py-1 font-medium">{unit === 'week' ? 'Week of' : 'Month'}</th>
                  <th className="py-1 font-medium">Monthly recurring revenue</th>
                  <th className="py-1 font-medium">New accounts</th>
                </tr>
              </thead>
              <tbody>
                {points.map((p) => (
                  <tr key={p.start} className="border-t border-line-1">
                    <td className="py-1">{periodLabel(p.start, unit)}</td>
                    <td className="py-1 font-mono">{formatCad(p.mrrCents)}</td>
                    <td className="py-1 font-mono">{p.newAccounts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </Card>
        <Card title="By plan">
          {revenue.byPlan.length ? (
            <ul className="space-y-3">
              {revenue.byPlan.map((p) => (
                <li key={p.planCode} className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block font-medium text-text">{p.planName}</span>
                    <span className="block text-xs text-text-2">
                      {p.businesses} {p.businesses === 1 ? 'business' : 'businesses'}, {p.accounts} {p.accounts === 1 ? 'account' : 'accounts'}
                    </span>
                  </span>
                  <span className="font-mono text-sm text-text-strong">{formatCad(p.mrrCents)}/mo</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-text-2">No paying accounts yet.</p>
          )}
        </Card>
      </div>
    </section>
  )
}
