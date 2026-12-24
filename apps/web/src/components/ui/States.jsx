import { cx } from '../../lib/cx.js'
import { Button } from './Button.jsx'

/** Message and at most one action. action: { label, onClick } */
export function EmptyState({ title, message, action, className }) {
  return (
    <div className={cx('empty-state a-fade rounded-card border border-line-2 bg-soft px-4 py-10 text-center', className)}>
      <p className="font-display text-lg font-semibold text-text-strong">{title}</p>
      {message && <p className="mx-auto mt-1 max-w-prose text-sm text-text-2">{message}</p>}
      {action && (
        <Button variant="secondary" className="mt-4" onClick={action.onClick}>
          {action.label}
        </Button>
      )}
    </div>
  )
}

/** Announced immediately. action is usually { label: 'Try again', onClick: retry }. */
export function ErrorState({ title = 'Something went wrong', message, action, className }) {
  return (
    <div
      role="alert"
      className={cx('a-fade rounded-card border border-danger/30 bg-danger-bg px-4 py-10 text-center', className)}
    >
      <p className="font-display text-lg font-semibold text-danger">{title}</p>
      {message && <p className="mx-auto mt-1 max-w-prose text-sm text-text">{message}</p>}
      {action && (
        <Button variant="secondary" className="mt-4" onClick={action.onClick}>
          {action.label}
        </Button>
      )}
    </div>
  )
}
