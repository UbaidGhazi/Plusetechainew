import { cx } from '../../lib/cx.js'
import { SAMPLE } from './content.js'

/** One line under or over a picture: says its businesses, people and figures are illustrative. */
export function SampleNote({ as: Tag = 'p', className }) {
  return <Tag className={cx('text-xs text-text-2', className)}>{SAMPLE.note}</Tag>
}
