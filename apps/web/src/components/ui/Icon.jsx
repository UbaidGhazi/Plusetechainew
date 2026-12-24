import { cx } from '../../lib/cx.js'
import { ICONS } from '../../layouts/icons.js'

/** A decorative line icon by name (layouts/icons.js). */
export function Icon({ name, className }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className={cx('size-[18px] shrink-0', className)} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d={ICONS[name]} />
    </svg>
  )
}
