import { Link, useSearchParams } from 'react-router'
import { DataTable, UsageMeter } from '../../components/ui/index.js'
import { useCalls } from '../../features/app/api.js'
import { Card, QueryState } from '../../features/app/parts.jsx'
import { formatDate, formatDateTime } from '../../features/leads/labels.js'
import { PageHeader } from '../../layouts/PageHeader.jsx'
import { useAuth } from '../../lib/auth.jsx'
import { useTitle } from '../../lib/useTitle.js'

// /app/calls (phone plans only): calls the AI receptionist handled, with the caller, the callback
// summary and minutes, and minutes used against each business's cap. No audio or transcripts.

const selectClass =
  'a-colors h-11 rounded-pill border border-line-2 bg-page px-3 text-sm text-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue'

export default function Calls() {
  useTitle('Calls')
  const [params, setParams] = useSearchParams()
  const { me } = useAuth()
  const filters = { businessId: params.get('businessId') ?? '', page: Number(params.get('page') ?? 1) }
  const calls = useCalls(filters)
  const phoneBusinesses = (me?.businesses ?? []).filter((b) => b.screens.includes('calls'))

  const update = (next) => {
    const qs = new URLSearchParams(params)
    for (const [k, v] of Object.entries(next)) (v && v !== 1 ? qs.set(k, String(v)) : qs.delete(k))
    setParams(qs, { replace: true })
  }

  const columns = [
    { key: 'startedAt', header: 'Date', render: (c) => formatDateTime(c.startedAt) },
    ...(phoneBusinesses.length > 1 ? [{ key: 'businessName', header: 'Business' }] : []),
    { key: 'caller', header: 'Caller' },
    {
      key: 'summary',
      header: 'Callback summary',
      render: (c) => (
        <span>
          {c.summary}
          {c.leadId && (
            <>
              {' '}
              <Link to={`/app/leads/${c.leadId}`} className="font-mono text-blue-ink underline-offset-4 hover:underline">
                {c.leadRef}
              </Link>
            </>
          )}
        </span>
      ),
    },
    { key: 'minutes', header: 'Minutes', render: (c) => c.minutes.toLocaleString() },
  ]

  return (
    <section aria-labelledby="calls-title" className="space-y-6">
      <PageHeader id="calls-title" title="Calls" eyebrow="Dashboard" tint="price-lilac" description="Calls your AI receptionist answered. At the cap, calls go to your voicemail until the next cycle." />

      {phoneBusinesses.length > 1 && (
        <div>
          <label htmlFor="calls-business" className="sr-only">
            Business
          </label>
          <select id="calls-business" value={filters.businessId} onChange={(e) => update({ businessId: e.target.value, page: 1 })} className={selectClass}>
            <option value="">All businesses</option>
            {phoneBusinesses.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <QueryState query={calls} label="calls">
        {(data) => (
          <>
            <div className="grid gap-4 lg:grid-cols-2">
              {data.usage.map((u) => (
                <Card key={u.businessId} title={u.businessName}>
                  <p className="mb-3 text-sm text-text-2">
                    Cycle {formatDate(u.cycleStart)} – {formatDate(u.cycleEnd)}
                  </p>
                  {u.limit != null ? <UsageMeter label="Voice minutes" used={u.used} limit={u.limit} unit="min" /> : <p className="text-sm text-text-2">No minute cap set.</p>}
                </Card>
              ))}
            </div>
            <DataTable
              caption="Calls"
              columns={columns}
              rows={data.items}
              pageSize={data.pageSize}
              page={data.page}
              totalRows={data.total}
              onPageChange={(page) => update({ page })}
              empty={{ title: 'No calls yet', message: 'Calls your receptionist answers will show here.' }}
            />
          </>
        )}
      </QueryState>
    </section>
  )
}
