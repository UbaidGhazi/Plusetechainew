import { cx } from '../../lib/cx.js'

/** Grey loading block. Hidden from screen readers: mark the container aria-busy instead. */
export function Skeleton({ className }) {
  return <div aria-hidden="true" className={cx('a-skeleton rounded-control', className ?? 'h-4 w-full')} />
}
