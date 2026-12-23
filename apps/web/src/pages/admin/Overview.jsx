import { Link } from 'react-router'
import { UsageMeter } from '../../components/ui/index.js'
import { useAdminOverview } from '../../features/admin/api.js'
import { Revenue } from '../../features/admin/Revenue.jsx'
import { LEVEL_CLASSES, LEVEL_LABELS, describeAdminActivity } from '../../features/admin/labels.js'
import { Card, QueryState } from '../../features/app/parts.jsx'
import { formatDateTime } from '../../features/leads/labels.js'
import { PageHeader } from '../../layouts/PageHeader.jsx'
import { cx } from '../../lib/cx.js'
import { useTitle } from '../../lib/useTitle.js'

// /admin: what needs an admin today. Active businesses, usage at 80% and over, failed deliveries
// and pending approvals, each linking to the screen where it is handled.

export default function AdminOverview() {
  useTitle('Admin overview')
  const overview = useAdminOverview()

  return (
    <section aria-labelledby="admin-overview-title" className="space-y-6">
      <PageHeader id="admin-overview-title" title="Overview" eyebrow="Admin panel" description="Businesses, usage warnings, failed deliveries and requests waiting for a decision." />
      <QueryState query={overview} label="the overview">
        {(data) => {
          const tiles = [
            { label: 'Active businesses', value: data.activeBusinesses, to: '/admin/tenants', color: 'sec-tenants' },
            { label: 'Usage at 80% or more', value: data.usageWarnings.length, to: '/admin/usage', color: 'sec-usage', alert: data.usageWarnings.length > 0 },
            { label: 'Failed deliveries', value: data.failedDeliveries, to: '/admin/activity?level=error', color: 'sec-activity', alert: data.failedDeliveries > 0 },
            { label: 'Pending approvals', value: data.pendingApprovals, to: '/admin/approvals', color: 'sec-approvals', alert: data.pendingApprovals > 0 },
          ]
          return (
            <>
              <ul aria-label="Summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {tiles.map((t) => (
                  <li key={t.label} className={cx('dash-tile section-color rounded-[14px]', t.color)}>
                    <Link to={t.to} className="block min-h-11 rounded-[14px] p-4 focus-visible:outline-2 focus-visible:outline-blue">
                      <span className="block text-sm font-medium text-text-2">{t.label}</span>{' '}
                      <span className="mt-1 block font-display text-3xl font-semibold text-text-strong">{t.value}</span>
                      {t.alert && <span className="mt-1 block text-xs font-medium text-danger">Needs attention</span>}
                    </Link>
                  </li>
                ))}
              </ul>
              <p className="text-sm text-text-2">
                Accounts: {data.accounts.active} active, {data.accounts.onboarding ?? 0} setting up, {data.accounts.suspended} suspended, {data.accounts.cancelled} cancelled.
              </p>

              <Revenue revenue={data.revenue} />

              <div className="grid gap-4 lg:grid-cols-2">
                <Card title="Usage warnings">
                  {data.usageWarnings.length ? (
                    <ul className="space-y-4">
                      {data.usageWarnings.map((w) => (
                        <li key={w.businessId} className="space-y-2">
                          <p className="text-sm">
                            <Link to={`/admin/tenants/${w.tenantId}?tab=usage`} className="font-medium text-blue-ink underline-offset-4 hover:underline">
                              {w.businessName}
                            </Link>{' '}
                            <span className="text-text-2">· {w.tenantName}</span>
                          </p>
                          {w.voiceMinutesLimit != null && <UsageMeter label={`Voice minutes, ${w.businessName}`} used={w.voiceMinutesUsed} limit={w.voiceMinutesLimit} unit="min" />}
                          {w.chatSessionsLimit != null && <UsageMeter label={`Chat sessions, ${w.businessName}`} used={w.chatSessionsUsed} limit={w.chatSessionsLimit} unit="chats" />}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-text-2">No business is at 80% of an allowance.</p>
                  )}
                </Card>
                <Card title="Recent warnings" actions={<Link to="/admin/activity?level=warning" className="text-sm font-medium text-blue-ink underline-offset-4 hover:underline">Activity log</Link>}>
                  {data.recentWarnings.length ? (
                    <ul className="divide-y divide-line-1">
                      {data.recentWarnings.map((w) => (
                        <li key={w.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                          <span className="min-w-0 text-sm text-text">{describeAdminActivity(w)}</span>
                          <span className="flex items-center gap-2">
                            <span className={cx('rounded-pill px-2 py-0.5 text-xs font-medium', LEVEL_CLASSES[w.level])}>{LEVEL_LABELS[w.level]}</span>
                            <span className="text-xs text-text-2">{formatDateTime(w.createdAt)}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-text-2">No warnings.</p>
                  )}
                </Card>
              </div>
            </>
          )
        }}
      </QueryState>
    </section>
  )
}
