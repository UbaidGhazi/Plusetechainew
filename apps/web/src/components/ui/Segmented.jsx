import { cx } from '../../lib/cx.js'

/** A small switch between a few views; the white thumb slides to the chosen one. options: [value, label, icon?] */
export function Segmented({ label, options, value, onChange, className }) {
  const index = Math.max(0, options.findIndex(([v]) => v === value))
  return (
    <div role="group" aria-label={label} className={cx('segmented', className)} style={{ '--n': options.length, '--at': index }}>
      <span aria-hidden="true" className="segmented-thumb" />
      {options.map(([v, text, icon]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)} className="segmented-item">
          {icon && (
            <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <path d={icon} />
            </svg>
          )}
          {text}
        </button>
      ))}
    </div>
  )
}
