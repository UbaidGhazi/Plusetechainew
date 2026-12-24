import { cx } from '../../lib/cx.js'
import { photoOf } from './people.js'

// A round profile picture for the demo pictures: the person's stock portrait when there is one,
// otherwise their initials on a soft colour picked from the name (so it stays the same each time).
// Decorative: the name is always written next to it.

const TINTS = ['bg-blue-tint text-blue-ink', 'bg-purple/10 text-violet', 'bg-mint text-booked-ink', 'bg-due-bg text-due-ink', 'bg-assigned-bg text-assigned-ink']
const tintOf = (name) => TINTS[[...name].reduce((n, c) => n + c.charCodeAt(0), 0) % TINTS.length]
const initials = (name) =>
  name
    .split(' ')
    .map((w) => w[0])
    .slice(0, 2)
    .join('')

export function Avatar({ name, className = 'size-6', ring = false }) {
  const photo = photoOf(name)
  const shape = cx('inline-grid shrink-0 place-items-center overflow-hidden rounded-pill', ring && 'ring-2 ring-page', className)
  if (photo) return <img src={photo} alt="" aria-hidden="true" width="64" height="64" loading="lazy" decoding="async" className={cx(shape, 'object-cover')} />
  return (
    <span aria-hidden="true" className={cx(shape, 'text-[0.6em] font-semibold', tintOf(name))}>
      {initials(name)}
    </span>
  )
}

/** A few people overlapping slightly, e.g. who can see a view. */
export function AvatarStack({ names, className = 'size-5' }) {
  return (
    <span className="flex -space-x-1.5">
      {names.map((n) => (
        <Avatar key={n} name={n} ring className={className} />
      ))}
    </span>
  )
}
