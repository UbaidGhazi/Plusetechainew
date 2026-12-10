import { cx } from '../../lib/cx.js'
import { SAMPLE } from './content.js'

/** "Sample data" on a picture of made-up businesses, people or figures. Visible and read aloud. */
export function SampleBadge({ className }) {
  return (
    <span className={cx('rounded-pill border-[0.5px] border-line-3 bg-page/90 px-2.5 py-1 text-xs font-medium text-text-2 backdrop-blur-sm', className)}>
      {SAMPLE.badge}
    </span>
  )
}

/** One line under or over a picture: says its businesses, people and figures are illustrative. */
export function SampleNote({ as: Tag = 'p', className }) {
  return <Tag className={cx('text-xs text-text-2', className)}>{SAMPLE.note}</Tag>
}
