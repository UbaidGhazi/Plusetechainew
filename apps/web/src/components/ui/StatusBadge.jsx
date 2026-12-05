import { cx } from '../../lib/cx.js'
import { STATUS_CLASSES } from './status.js'

export function StatusBadge({ status, className }) {
  return (
    <span
      className={cx(
        'a-colors inline-flex items-center whitespace-nowrap rounded-pill px-2.5 py-1 text-xs font-medium',
        STATUS_CLASSES[status] ?? STATUS_CLASSES.Closed,
        className,
      )}
    >
      {status}
    </span>
  )
}
