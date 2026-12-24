import { cx } from '../../lib/cx.js'
import { usageLevel } from './usage.js'

const FILL = { ok: 'bg-blue', warn: 'usage-warn bg-due-ink', cap: 'bg-danger' }
const NOTE = {
  warn: { text: '80% used', className: 'bg-due-bg text-due-ink' },
  cap: { text: 'Limit reached', className: 'bg-danger-bg text-danger' },
}

/** Used vs limit, with a marker at 80%. The fill grows once (800 ms). */
export function UsageMeter({ label, used, limit, unit = '', className }) {
  const level = usageLevel(used, limit)
  const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0
  const amount = `${used.toLocaleString()} of ${limit.toLocaleString()}${unit ? ` ${unit}` : ''}`
  const note = NOTE[level]

  return (
    <div className={cx('meter-box rounded-card border border-line-2 bg-page p-4', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-medium text-text">{label}</span>
        <span className="font-mono text-sm text-text-2">{amount}</span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={Math.min(used, limit)}
        aria-valuetext={`${amount}${note ? `, ${note.text}` : ''}`}
        className="relative mt-3 h-2 overflow-hidden rounded-pill bg-soft-2"
      >
        <div className={cx('a-meter h-full rounded-pill', FILL[level])} style={{ width: `${pct}%` }} />
        <div aria-hidden="true" className="absolute inset-y-0 left-[80%] w-0.5 bg-text-2" />
      </div>
      {note && (
        <p className={cx('mt-3 inline-flex rounded-pill px-2.5 py-1 text-xs font-medium', note.className)}>
          {note.text}
        </p>
      )}
    </div>
  )
}
