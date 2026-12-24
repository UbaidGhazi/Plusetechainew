import { cx } from '../../lib/cx.js'
import { AGENT_ACTIONS } from './content.js'

/** "Available now" or "Coming soon" for a plan, from `comingSoon` in plans.js (the one source). */
export function PlanStatus({ plan, className }) {
  return (
    <p className={cx('flex', className)}>
      <span
        className={cx(
          'inline-flex items-center gap-1.5 rounded-pill px-2.5 py-1 text-xs font-medium',
          plan.comingSoon ? 'bg-due-bg text-due-ink' : 'bg-mint text-booked-ink',
        )}
      >
        <span aria-hidden="true" className={cx('size-1.5 rounded-pill', plan.comingSoon ? 'bg-due-ink' : 'bg-booked-ink')} />
        {plan.comingSoon ? AGENT_ACTIONS.soon : AGENT_ACTIONS.live}
      </span>
    </p>
  )
}

/** The same amber pill for things that are not plans (Business GrowthOS). */
export function ComingSoon({ className }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-pill bg-due-bg px-2.5 py-1 text-xs font-medium text-due-ink', className)}>
      <span aria-hidden="true" className="size-1.5 rounded-pill bg-due-ink" />
      {AGENT_ACTIONS.soon}
    </span>
  )
}
