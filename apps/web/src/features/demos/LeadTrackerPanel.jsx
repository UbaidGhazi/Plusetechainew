import { StatusBadge } from '../../components/ui/StatusBadge.jsx'
import { cx } from '../../lib/cx.js'

/**
 * The lead tracker beside a demo: each lead with ID, channel, contact, request, status (always
 * with text), next action and due time. New leads appear at the top.
 * @param leads [{ id, channel, contact, request, status, next, due }]
 * @param actions (lead) => node, e.g. a staff-only "Book" button
 */
export function LeadTrackerPanel({ title = 'Lead tracker', leads, actions, className }) {
  return (
    <section aria-label={title} className={cx('rounded-[20px] border-[0.5px] border-line-2 bg-page p-4 md:p-5', className)}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-text-strong">{title}</h2>
        <span className="font-mono text-xs text-text-2">
          {leads.length} {leads.length === 1 ? 'lead' : 'leads'}
        </span>
      </div>
      {leads.length === 0 ? (
        <p className="mt-4 rounded-[14px] border border-dashed border-line-3 px-4 py-6 text-center text-sm text-text-2">No leads yet.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {leads.map((lead) => {
            const extra = actions?.(lead)
            return (
            <li
              key={lead.id}
              aria-label={`Lead ${lead.id}, ${lead.status}`}
              className={cx('a-reveal rounded-[14px] border-[0.5px] p-4', lead.status === 'Overdue' ? 'border-danger/30 bg-danger-bg/40' : 'border-line-2 bg-soft')}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-text-strong">
                  <span className="font-mono">{lead.id}</span> <span className="font-normal text-text-2">· {lead.channel}</span>
                </p>
                <StatusBadge status={lead.status} />
              </div>
              <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm">
                <dt className="text-text-2">Contact</dt>
                <dd className="min-w-0 break-words text-text">{lead.contact}</dd>
                <dt className="text-text-2">Request</dt>
                <dd className="min-w-0 break-words text-text">{lead.request}</dd>
                <dt className="text-text-2">Next action</dt>
                <dd className="text-text">{lead.next}</dd>
                <dt className="text-text-2">Due</dt>
                <dd className={cx('font-mono', lead.status === 'Overdue' ? 'font-semibold text-danger' : 'text-text')}>{lead.due}</dd>
              </dl>
              {extra && <div className="mt-3 flex flex-wrap gap-2">{extra}</div>}
            </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
