import { Link } from 'react-router'
import { UsageMeter } from '../../components/ui/index.js'
import { useAdminOverview } from '../../features/admin/api.js'
import { Figures, FollowUps, LeadCircle, NeedsAttention, RevenueByPlan } from '../../features/admin/OverviewCharts.jsx'
import { Revenue } from '../../features/admin/Revenue.jsx'
import { LEVEL_CLASSES, LEVEL_LABELS, describeAdminActivity } from '../../features/admin/labels.js'
import { Card, QueryState } from '../../features/app/parts.jsx'
import { formatDateTime } from '../../features/leads/labels.js'
import { PageHeader } from '../../layouts/PageHeader.jsx'
import { cx } from '../../lib/cx.js'
import { useTitle } from '../../lib/useTitle.js'

// /admin: how the month is going (leads, bookings, revenue) and what needs an admin today: due
// follow-ups, approvals, overdue leads, usage at 80% and over and failed deliveries, each linking
// to the screen where it is handled.

/** Today in Toronto, the day the figures below are counted in. */
const today = () => new Date().toLocaleDateString('en-CA', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Toronto' })

export default function AdminOverview() {
  useTitle('Admin overview')
  const overview = useAdminOverview()

  return (
    <section aria-labelledby="admin-overview-title" className="space-y-5">
      <PageHeader id="admin-overview-title" title="Overview" description={today()} />
      <QueryState query={overview} label="the overview">
        {(data) => {
          return (
            <>
              <Figures data={data} />
              <div className="grid gap-4 xl:grid-cols-3">
                <Revenue revenue={data.revenue} className="xl:col-span-2" />
                <FollowUps followUps={data.followUps} />
              </div>
              <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
                <LeadCircle leads={data.leads} />
                <NeedsAttention data={data} />
                <RevenueByPlan byPlan={data.revenue.byPlan} />
              </div>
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
              <p className="text-sm text-text-2">
                Accounts: {data.accounts.active} active, {data.accounts.onboarding ?? 0} setting up, {data.accounts.suspended} suspended, {data.accounts.cancelled} cancelled.
              </p>
            </>
          )
        }}
      </QueryState>
    </section>
  )
}
