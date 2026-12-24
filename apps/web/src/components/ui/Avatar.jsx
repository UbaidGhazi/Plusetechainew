import { cx } from '../../lib/cx.js'
import { initials } from '../../lib/initials.js'

/** A person's initials in one of four colours (always the same for the same name). Decorative: show the name too. */
export function Avatar({ name, className }) {
  if (!name) return <span aria-hidden="true" className={cx('avatar avatar-none', className)} />
  const tone = [...name].reduce((n, c) => n + c.charCodeAt(0), 0) % 4
  return (
    <span aria-hidden="true" className={cx(`avatar avatar-${tone}`, className)}>
      {initials(name)}
    </span>
  )
}
