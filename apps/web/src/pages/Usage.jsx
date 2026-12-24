import { useSearchParams } from 'react-router'
import { EmptyState, ErrorState, Skeleton } from '../components/ui/index.js'
import { buttonClasses } from '../components/ui/buttonStyles.js'
import { useAuth } from '../lib/auth.jsx'
import { usageQueryString, useTenants, useUsage } from '../features/admin/api.js'
import { AgentStat } from '../features/admin/AgentStat.jsx'
import { UsageCards } from '../features/admin/UsageCards.jsx'
import { usageLevel } from '../components/ui/usage.js'
import { PageHeader } from '../layouts/PageHeader.jsx'

// /app/usage (spec 11): minutes and chats against the package allowance for one billing cycle.
// Amber from 80%, red at the limit. Allowances reset each cycle; nothing carries over.
// /admin/usage is the same screen across customers, with an account filter and links to the caps.

const selectClass =
  'a-colors h-10 rounded-pill border border-line-2 bg-page px-3 text-sm text-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue'

const sum = (rows, key) => rows.reduce((n, r) => n + (r[key] ?? 0), 0)
const nearLimit = (r) =>
  [[r.voiceMinutesUsed, r.voiceMinutesLimit], [r.chatSessionsUsed, r.chatSessionsLimit], [r.waConversationsUsed, r.waConversationsLimit]].some(([used, limit]) => limit != null && usageLevel(used ?? 0, limit) !== 'ok')

/** The rows on screen added up. */
function Totals({ rows }) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
      <AgentStat icon="businesses" tone="green" label="Businesses" value={rows.length} />
      <AgentStat icon="voice" tone="amber" label="Voice minutes" value={sum(rows, 'voiceMinutesUsed').toLocaleString()} />
      <AgentStat icon="agent" label="Chat sessions" value={sum(rows, 'chatSessionsUsed').toLocaleString()} />
      <AgentStat icon="usage" tone="pink" label="At 80% or more" value={rows.filter(nearLimit).length} note="Close to or at a limit" />
    </dl>
  )
}

function AccountFilter({ value, onChange }) {
  const tenants = useTenants()
  const accounts = (tenants.data ?? []).filter((t) => !t.internal)
  return (
    <div>
      <label htmlFor="usage-account" className="sr-only">
        Customer account
      </label>
      <select id="usage-account" value={value} onChange={(e) => onChange(e.target.value)} className={selectClass}>
        <option value="">All customers</option>
        {accounts.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
    </div>
  )
}

export default function Usage() {
  const [params, setParams] = useSearchParams()
  const { me, user } = useAuth()
  const isAdmin = user?.role === 'admin'
  const filters = { cycle: params.get('cycle') ?? 'current', businessId: params.get('businessId') ?? '', tenantId: isAdmin ? (params.get('tenantId') ?? '') : '' }
  const usage = useUsage(filters)
  const businesses = me?.businesses ?? []
  const showBusinessFilter = !isAdmin && businesses.length > 1

  const update = (key, value) => {
    const next = new URLSearchParams(params)
    if (value && !(key === 'cycle' && value === 'current')) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  return (
    <section aria-labelledby="usage-title" className="glass-stage space-y-6">
      <PageHeader
        id="usage-title"
        title="Usage"
        description="Allowances reset at the start of each billing cycle. Unused minutes and chats do not carry over."
        actions={
          <a href={`/api/usage?${usageQueryString(filters, { format: 'csv' })}`} download className={buttonClasses({ variant: 'secondary' })}>
            Export CSV
          </a>
        }
      />

      <div className="flex flex-wrap gap-2">
        <div>
          <label htmlFor="usage-cycle" className="sr-only">
            Billing cycle
          </label>
          <select id="usage-cycle" value={filters.cycle} onChange={(e) => update('cycle', e.target.value)} className={selectClass}>
            <option value="current">Current cycle</option>
            <option value="previous">Previous cycle</option>
          </select>
        </div>
        {isAdmin && <AccountFilter value={filters.tenantId} onChange={(v) => update('tenantId', v)} />}
        {showBusinessFilter && (
          <div>
            <label htmlFor="usage-business" className="sr-only">
              Business
            </label>
            <select id="usage-business" value={filters.businessId} onChange={(e) => update('businessId', e.target.value)} className={selectClass}>
              <option value="">All businesses</option>
              {businesses.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {usage.isPending ? (
        <div className="grid gap-4 lg:grid-cols-2" role="status" aria-busy="true" aria-label="Loading usage">
          <Skeleton className="h-64" />
          <Skeleton className="h-64" />
        </div>
      ) : usage.isError ? (
        <ErrorState title="We could not load usage" message="Check your connection and try again." action={{ label: 'Try again', onClick: () => usage.refetch() }} />
      ) : usage.data.rows.length === 0 ? (
        <EmptyState title="No usage to show" message="No business matches this filter." />
      ) : (
        <>
          <Totals rows={usage.data.rows} />
          <UsageCards rows={usage.data.rows} capHref={isAdmin ? (r) => `/admin/tenants/${r.tenantId}?tab=channels` : undefined} />
        </>
      )}
    </section>
  )
}
