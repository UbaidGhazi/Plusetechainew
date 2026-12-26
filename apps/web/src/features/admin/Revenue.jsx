import { useState } from 'react'
import { formatCad } from '@pulse/shared'
import { Segmented } from '../../components/ui/index.js'
import { ICONS } from '../../layouts/icons.js'
import { Card } from '../app/parts.jsx'

// Revenue on the admin overview (docs/leads-revenue-agents-plan.md, part 2). What the active and
// paying accounts' plans are worth in C$, and above it what Stripe took by card.
// One series, so one hue and no legend; a line or bars; hover or focus a period for its value; a table view for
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

function RevenueChart({ points, unit, shape }) {
  const [active, setActive] = useState(null)
  const max = niceMax(Math.max(...points.map((p) => p.mrrCents)))
  const plotW = W - PAD.left - PAD.right
  const plotH = H - PAD.top - PAD.bottom
  const slot = plotW / points.length
  const barW = Math.max(6, Math.min(36, slot - 2 * 2 - 8)) // thin bars, 2px+ surface gap between them
  const y = (v) => PAD.top + plotH - (v / max) * plotH
  const ticks = [0, max / 2, max]
  const hovered = active != null ? points[active] : null
  const at = active ?? points.length - 1 // the dot rests on the latest period
  const cx = (i) => PAD.left + i * slot + slot / 2
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${cx(i)},${y(p.mrrCents)}`).join(' ')

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="group" aria-label={`Monthly recurring revenue, last 12 ${unit}s. Latest: ${formatCad(points.at(-1)?.mrrCents ?? 0)}.`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke="var(--color-line-2)" strokeWidth="1" />
            <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="fill-text-2 text-[11px]">
              {compact(t)}
            </text>
          </g>
        ))}
        {shape === 'line' && (
          <g key={unit} className="chart-line">
            <path d={`${line} L${cx(points.length - 1)},${y(0)} L${cx(0)},${y(0)} Z`} fill="var(--chart-1)" fillOpacity="0.12" />
            <path d={line} fill="none" stroke="var(--chart-1)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            <circle cx={cx(at)} cy={y(points[at].mrrCents)} r="5" fill="var(--chart-1)" stroke="var(--color-page)" strokeWidth="2" />
          </g>
        )}
        {points.map((p, i) => {
          const x = PAD.left + i * slot + (slot - barW) / 2
          const h = Math.max(0, y(0) - y(p.mrrCents))
          const r = Math.min(4, h / 2)
          return (
            <g key={p.start}>
              {shape === 'bars' && h > 0 && (
                <path
                  className="chart-bar"
                  d={`M${x},${y(0)} V${y(0) - h + r} Q${x},${y(0) - h} ${x + r},${y(0) - h} H${x + barW - r} Q${x + barW},${y(0) - h} ${x + barW},${y(0) - h + r} V${y(0)} Z`}
                  fill="var(--chart-1)"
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
                role="img"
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
          <text x={cx(points.length - 1)} y={y(points.at(-1).mrrCents) - 10} textAnchor="middle" className="fill-text-strong text-[11px] font-semibold">
            {compact(points.at(-1).mrrCents)}
          </text>
        )}
      </svg>
      {hovered && (
        <div
          role="presentation"
          className="pointer-events-none absolute top-0 rounded-control border border-line-2 bg-page px-3 py-2 text-xs shadow-md"
          style={{ left: `${(cx(active) / W) * 100}%`, transform: `translateX(${active > points.length - 3 ? '-85%' : '-50%'})` }}
        >
          <p className="font-medium text-text-strong">{unit === 'week' ? `Week of ${periodLabel(hovered.start, 'week')}` : periodLabel(hovered.start, 'month')}</p>
          <p className="text-text">{formatCad(hovered.mrrCents)} a month</p>
          <p className="text-text-2">{hovered.newAccounts} new {hovered.newAccounts === 1 ? 'account' : 'accounts'}</p>
        </div>
      )}
    </div>
  )
}

export function Revenue({ revenue, className }) {
  const [unit, setUnit] = useState('month')
  const [shape, setShape] = useState('line')
  const points = unit === 'week' ? revenue.weekly : revenue.monthly
  return (
    <Card
      title="Monthly recurring revenue"
      className={className}
      actions={
        <div className="flex flex-wrap gap-2">
          <Segmented label="Chart type" value={shape} onChange={setShape} options={[['line', 'Line', ICONS.line], ['bars', 'Bars', ICONS.bars]]} />
          <Segmented label="Chart period" value={unit} onChange={setUnit} options={[['week', 'Weekly'], ['month', 'Monthly']]} />
        </div>
      }
    >
      <p className="mb-4 flex flex-wrap items-baseline gap-x-2.5">
        <span className="font-display text-[28px] font-bold text-text-strong">{formatCad(revenue.mrrCents)}</span>
        <span className="text-[13px] text-text-2">Plan value a month from active and paying accounts. Setup fees this month: {formatCad(revenue.setupFeesThisMonthCents)}.</span>
      </p>
      {revenue.byCard && (
        <p className="mb-4 flex flex-wrap items-baseline gap-x-2 text-sm text-text" data-testid="card-revenue">
          <span>
            Paid by card this month: <strong className="text-text-strong">{formatCad(revenue.byCard.thisMonthCents)}</strong>, of which setup fees{' '}
            {formatCad(revenue.byCard.setupThisMonthCents)}. In total: {formatCad(revenue.byCard.totalCents)}.
          </span>
          {revenue.byCard.test && <span className="rounded-pill bg-due-bg px-2 py-0.5 text-xs font-medium text-due-ink">Test payments, no real money</span>}
        </p>
      )}
      <RevenueChart points={points} unit={unit} shape={shape} />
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
  )
}
