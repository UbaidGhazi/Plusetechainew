import { Link, useParams, useSearchParams } from 'react-router'
import { EmptyState, ErrorState, Skeleton } from '../components/ui/index.js'
import { cx } from '../lib/cx.js'
import { useTenant } from '../features/admin/api.js'
import { TENANT_STATUS_CLASSES, TENANT_STATUS_LABELS, planName } from '../features/admin/labels.js'
import { TenantTabs } from '../features/admin/TenantTabs.jsx'
import { PageHeader } from '../layouts/PageHeader.jsx'
import { AccountPanel, ChannelsPanel, ProfilePanel, RoutingPanel, UsagePanel } from '../features/admin/TenantPanels.jsx'
import { AccessPanel } from '../features/admin/AccessPanel.jsx'
import { AgentSummaryPanel } from '../features/admin/AgentSummaryPanel.jsx'
import { GoLiveChecklist } from '../features/admin/GoLiveChecklist.jsx'

// /admin/tenants/:id (spec 12): Profile, Routing, Channels, Dashboard access, Usage and Account tabs.
// Deskavo's own account also has a Website agent tab (its agent's chats, requests and usage).
// The chosen tab is in the URL (?tab=channels) so a link can open it directly.

const TABS = [
  { key: 'profile', label: 'Profile', Panel: ProfilePanel },
  { key: 'routing', label: 'Routing', Panel: RoutingPanel },
  { key: 'channels', label: 'Channels', Panel: ChannelsPanel },
  { key: 'access', label: 'Dashboard access', Panel: AccessPanel },
  { key: 'usage', label: 'Usage', Panel: UsagePanel },
  { key: 'account', label: 'Account', Panel: AccountPanel },
]

export default function Tenant() {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const tenant = useTenant(id)
  const tabs = tenant.data?.internal ? [...TABS.slice(0, 5), { key: 'agent', label: 'Website agent', Panel: AgentSummaryPanel }, TABS[5]] : TABS
  const tab = tabs.find((t) => t.key === params.get('tab')) ?? tabs[0]

  const back = (
    <Link to="/admin/tenants" className="text-sm font-medium text-blue-ink underline-offset-4 hover:underline">
      ← All tenants
    </Link>
  )

  if (tenant.isPending) {
    return (
      <section className="space-y-4" role="status" aria-busy="true" aria-label="Loading tenant">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-64" />
      </section>
    )
  }
  if (tenant.isError) {
    return (
      <section aria-labelledby="tenant-title" className="space-y-4">
        {back}
        <h1 id="tenant-title" className="font-display text-2xl font-semibold text-text-strong">
          Tenant
        </h1>
        {tenant.error?.status === 404 ? (
          <EmptyState title="Tenant not found" message="It may have been removed, or the link is wrong." />
        ) : (
          <ErrorState title="We could not load this tenant" action={{ label: 'Try again', onClick: () => tenant.refetch() }} />
        )}
      </section>
    )
  }

  const t = tenant.data
  return (
    <section aria-labelledby="tenant-title" className="space-y-6">
      {back}
      <PageHeader id="tenant-title" title={t.name} eyebrow="Admin panel · Tenant" tint="price-peach">
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className={cx('rounded-pill px-2.5 py-1 text-xs font-medium', TENANT_STATUS_CLASSES[t.status])}>{TENANT_STATUS_LABELS[t.status]}</span>
          <span className="rounded-pill bg-page/80 px-2.5 py-1 text-xs font-medium text-text">{planName(t.planCode)}</span>
        </div>
      </PageHeader>
      <GoLiveChecklist tenant={t} />
      <TenantTabs
        tabs={tabs}
        value={tab.key}
        idPrefix="tenant"
        onChange={(key) => setParams(key === 'profile' ? {} : { tab: key }, { replace: true })}
      >
        <tab.Panel tenant={t} />
      </TenantTabs>
    </section>
  )
}
