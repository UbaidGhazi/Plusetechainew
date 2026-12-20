import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/apiClient.js'
import { cx } from '../../lib/cx.js'

// The go-live checklist on an account's page (docs/leads-revenue-agents-plan.md, part 4): the steps
// to take a new client live, each worked out by the API from the account's data, with a hint for
// the next one. Hidden for Deskavo's own account and once every step is done.

export function GoLiveChecklist({ tenant }) {
  const goLive = useQuery({
    queryKey: ['admin', 'tenants', tenant.id, 'go-live'],
    queryFn: () => api(`/admin/tenants/${tenant.id}/go-live`),
    enabled: !tenant.internal,
  })
  if (tenant.internal || !goLive.data || goLive.data.done === goLive.data.total) return null
  const { steps, done, total } = goLive.data
  const next = steps.find((s) => !s.done)
  return (
    <section aria-labelledby="go-live-title" className="dash-card rounded-[16px] p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="go-live-title" className="font-display text-lg font-semibold text-text-strong">
          Go-live checklist
        </h2>
        <p className="text-sm text-text-2">
          {done} of {total} done
        </p>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-pill bg-line-2" aria-hidden="true">
        <div className="h-full bg-blue" style={{ width: `${(done / total) * 100}%` }} />
      </div>
      <ol className="mt-4 grid gap-2 sm:grid-cols-2">
        {steps.map((s) => (
          <li key={s.key} className="flex items-start gap-2 text-sm">
            <span
              aria-hidden="true"
              className={cx('mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-pill text-[11px] font-semibold', s.done ? 'bg-mint text-booked-ink' : 'border border-line-4 text-text-2')}
            >
              {s.done ? '✓' : ''}
            </span>
            <span>
              <span className={cx(s.done ? 'text-text-2' : 'font-medium text-text')}>{s.label}</span>
              <span className="sr-only">{s.done ? ' (done)' : ' (to do)'}</span>
              {s === next && s.hint && <span className="block text-xs text-text-2">Next: {s.hint}</span>}
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}
