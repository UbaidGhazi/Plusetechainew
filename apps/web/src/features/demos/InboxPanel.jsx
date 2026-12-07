import { StatusBadge } from '../../components/ui/StatusBadge.jsx'
import { cx } from '../../lib/cx.js'

/**
 * One business's callback inbox. Each business has its own panel, so a summary can only ever
 * show up in the inbox of the business the caller chose.
 * @param items [{ id, name, number, reason, receivedAt, status }]
 */
export function InboxPanel({ businessName, items, className }) {
  const id = `inbox-${businessName.replace(/\W+/g, '-').toLowerCase()}`
  return (
    <section aria-labelledby={id} className={cx('rounded-[20px] border-[0.5px] border-line-2 bg-page p-4 md:p-5', className)}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 id={id} className="text-base font-semibold text-text-strong">
          Inbox · {businessName}
        </h2>
        <span className="font-mono text-xs text-text-2">
          {items.length} {items.length === 1 ? 'request' : 'requests'}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="mt-4 rounded-[14px] border border-dashed border-line-3 px-4 py-6 text-center text-sm text-text-2">No callback requests yet.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {items.map((item) => (
            <li key={item.id} className="a-reveal rounded-[14px] border-[0.5px] border-line-2 bg-soft p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-text-strong">Callback request</p>
                <StatusBadge status={item.status} />
              </div>
              <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm">
                <dt className="text-text-2">Name</dt>
                <dd className="min-w-0 break-words text-text">{item.name}</dd>
                <dt className="text-text-2">Callback</dt>
                <dd className="font-mono text-text">{item.number}</dd>
                <dt className="text-text-2">Reason</dt>
                <dd className="min-w-0 break-words text-text">{item.reason}</dd>
                <dt className="text-text-2">Received</dt>
                <dd className="text-text">{item.receivedAt}</dd>
              </dl>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
