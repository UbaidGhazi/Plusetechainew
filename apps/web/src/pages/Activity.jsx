import { useSearchParams } from 'react-router'
import * as Accordion from '@radix-ui/react-accordion'
import { ACTIVITY_LEVELS } from '@pulse/shared'
import { Button, EmptyState, ErrorState, Icon, Skeleton } from '../components/ui/index.js'
import { cx } from '../lib/cx.js'
import { formatDateTime } from '../features/leads/labels.js'
import { IconTile } from '../features/admin/AgentStat.jsx'
import { useActivity, useTenants } from '../features/admin/api.js'
import { LEVEL_CLASSES, LEVEL_LABELS, describeAdminActivity } from '../features/admin/labels.js'
import { PageHeader } from '../layouts/PageHeader.jsx'

// /admin/activity (spec 12): who did what and when, newest first, 50 a page. Filter by level and
// tenant; open a row to see its details. Corrections list field names only, never personal data.

const selectClass =
  'a-colors h-10 rounded-pill border border-line-2 bg-page px-3 text-sm text-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue'

const LEVEL_LOOK = { info: { icon: 'activity', tone: 'blue' }, warning: { icon: 'bell', tone: 'amber' }, error: { icon: 'bell', tone: 'red' } }

const DETAIL_LABELS = { from: 'From', to: 'To', reason: 'Reason', kind: 'Kind', version: 'Version', items: 'Answers', fields: 'Fields', planCode: 'Package' }

function Details({ entry, tenantName }) {
  const pairs = [
    ['Who', entry.actor?.name ?? 'System'],
    ['When', new Date(entry.createdAt).toLocaleString('en-CA')],
    ...(tenantName ? [['Tenant', tenantName]] : []),
    ...(entry.entityType ? [['Record', entry.entityType.replace('_', ' ')]] : []),
    ...Object.entries(entry.details ?? {})
      .filter(([, v]) => v != null && v !== '')
      .map(([k, v]) => [DETAIL_LABELS[k] ?? k, Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? JSON.stringify(v) : String(v)]),
  ]
  return (
    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
      {pairs.map(([k, v], i) => (
        <div key={`${k}-${i}`} className="contents">
          <dt className="text-text-2">{k}</dt>
          <dd className="break-words text-text">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

export default function Activity() {
  const [params, setParams] = useSearchParams()
  const level = params.get('level') ?? ''
  const tenantId = params.get('tenantId') ?? ''
  const page = Number(params.get('page') ?? 1)
  const activity = useActivity({ level, tenantId, page })
  const tenants = useTenants()
  const tenantName = (id) => tenants.data?.find((t) => t.id === id)?.name

  const update = (changes) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    if (!('page' in changes)) next.delete('page')
    setParams(next, { replace: true })
  }

  const data = activity.data
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1

  return (
    <section aria-labelledby="activity-title" className="glass-stage space-y-6">
      <PageHeader
        id="activity-title"
        title="Activity log"
        description="Who did what and when, newest first. Open a row to see its details."
      />

      <div className="flex flex-wrap gap-2">
        <div>
          <label htmlFor="activity-level" className="sr-only">
            Level
          </label>
          <select id="activity-level" value={level} onChange={(e) => update({ level: e.target.value })} className={selectClass}>
            <option value="">All levels</option>
            {ACTIVITY_LEVELS.map((l) => (
              <option key={l} value={l}>
                {LEVEL_LABELS[l]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="activity-tenant" className="sr-only">
            Tenant
          </label>
          <select id="activity-tenant" value={tenantId} onChange={(e) => update({ tenantId: e.target.value })} className={selectClass}>
            <option value="">All tenants</option>
            {(tenants.data ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {activity.isPending ? (
        <div className="space-y-2" role="status" aria-busy="true" aria-label="Loading activity">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      ) : activity.isError ? (
        <ErrorState title="We could not load the activity log" message="Check your connection and try again." action={{ label: 'Try again', onClick: () => activity.refetch() }} />
      ) : data.items.length === 0 ? (
        <EmptyState
          title={level || tenantId ? 'Nothing matches these filters' : 'No activity yet'}
          action={level || tenantId ? { label: 'Clear filters', onClick: () => setParams({}, { replace: true }) } : undefined}
        />
      ) : (
        <>
          <Accordion.Root type="multiple" className="dash-card divide-y divide-line-1 overflow-hidden rounded-[16px]">
            {data.items.map((entry) => (
              <Accordion.Item key={entry.id} value={String(entry.id)}>
                <Accordion.Header>
                  <Accordion.Trigger className="a-colors group flex min-h-16 w-full hover:bg-soft flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue">
                    <IconTile {...LEVEL_LOOK[entry.level]} className="size-9 rounded-[11px]" />
                    <span className="min-w-0 flex-1 font-medium text-text">{describeAdminActivity(entry)}</span>
                    <span className={cx('rounded-pill px-2.5 py-1 text-xs font-semibold', LEVEL_CLASSES[entry.level])}>{LEVEL_LABELS[entry.level]}</span>
                    <span className="order-last basis-full text-sm text-text-2 sm:order-none sm:basis-auto">
                      {tenantName(entry.tenantId) ? `${tenantName(entry.tenantId)} · ` : ''}
                      {formatDateTime(entry.createdAt)}
                    </span>
                    <Icon name="down" className="size-4 text-text-2 transition-transform group-data-[state=open]:rotate-180" />
                  </Accordion.Trigger>
                </Accordion.Header>
                <Accordion.Content className="px-4 pb-4 sm:pl-16">
                  <Details entry={entry} tenantName={tenantName(entry.tenantId)} />
                </Accordion.Content>
              </Accordion.Item>
            ))}
          </Accordion.Root>

          <nav aria-label="Activity pages" className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-text-2">
              Page {data.page} of {pages} · {data.total.toLocaleString()} entries
            </p>
            <div className="flex gap-2">
              <Button variant="secondary" disabled={page <= 1} onClick={() => update({ page: page > 2 ? String(page - 1) : '' })}>
                Newer
              </Button>
              <Button variant="secondary" disabled={page >= pages} onClick={() => update({ page: String(page + 1) })}>
                Older
              </Button>
            </div>
          </nav>
        </>
      )}
    </section>
  )
}
