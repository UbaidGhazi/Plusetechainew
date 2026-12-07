import { useState } from 'react'
import { Link } from 'react-router'
import { Button, DataTable } from '../components/ui/index.js'
import { cx } from '../lib/cx.js'
import { useTenants } from '../features/admin/api.js'
import { CreateTenantDialog } from '../features/admin/CreateTenantDialog.jsx'
import { ChannelStates } from '../features/admin/UsageCards.jsx'
import { TENANT_STATUS_CLASSES, TENANT_STATUS_LABELS, planName } from '../features/admin/labels.js'
import { PageHeader } from '../layouts/PageHeader.jsx'

const TILES = [
  { label: 'Accounts', tint: 'price-peach', count: (list) => list.length },
  { label: 'Active', tint: 'dash-tile-mint', count: (list) => list.filter((t) => t.status === 'active').length },
  { label: 'Channels on', tint: 'price-blue', count: (list) => list.reduce((n, t) => n + t.channels.filter((c) => c.state === 'on').length, 0) },
  { label: '80% or more used', tint: 'price-lilac', count: (list) => list.filter((t) => t.usageWarning).length },
]

function TenantTiles({ tenants }) {
  return (
    <ul aria-label="Tenant summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {TILES.map((t, i) => (
        <li key={t.label} className={cx('dash-tile a-reveal rounded-[14px] p-4', t.tint)} style={{ '--i': i }}>
          <p className="text-sm text-text-2">{t.label}</p>
          <p className="mt-2 font-mono text-3xl font-semibold text-text-strong">{tenants ? t.count(tenants) : '–'}</p>
        </li>
      ))}
    </ul>
  )
}

// /admin/tenants (spec 12): every customer account with its package, status, channel states and
// a flag when any business is at 80% or more of an allowance this cycle.

export default function Tenants() {
  const tenants = useTenants()
  const [creating, setCreating] = useState(false)

  const columns = [
    {
      key: 'name',
      header: 'Account',
      sortable: true,
      render: (t) => (
        <Link to={t.id} className="font-medium text-blue-ink underline-offset-4 hover:underline">
          {t.name}
        </Link>
      ),
    },
    { key: 'plan', header: 'Package', sortable: true, sortValue: (t) => planName(t.planCode), render: (t) => planName(t.planCode) },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      render: (t) => (
        <span className={cx('inline-flex rounded-pill px-2.5 py-1 text-xs font-medium', TENANT_STATUS_CLASSES[t.status])}>
          {TENANT_STATUS_LABELS[t.status]}
        </span>
      ),
    },
    {
      key: 'channels',
      header: 'Channels',
      render: (t) => <ChannelStates channels={t.channels} />,
    },
    {
      key: 'usage',
      header: 'Usage',
      render: (t) =>
        t.usageWarning ? (
          <span className="inline-flex rounded-pill bg-due-bg px-2.5 py-1 text-xs font-medium text-due-ink">80% or more used</span>
        ) : (
          <span className="text-sm text-text-2">Under 80%</span>
        ),
    },
  ]

  return (
    <section aria-labelledby="tenants-title" className="space-y-6">
      <PageHeader
        id="tenants-title"
        title="Tenants"
        eyebrow="Admin panel"
        description="Every customer account with its package, status, channels and usage this cycle."
        tint="price-peach"
        actions={<Button onClick={() => setCreating(true)}>Create tenant</Button>}
      />

      <TenantTiles tenants={tenants.data} />

      <DataTable
        caption="Tenants"
        columns={columns}
        rows={tenants.data ?? []}
        loading={tenants.isPending}
        error={
          tenants.isError
            ? { title: 'We could not load tenants', message: 'Check your connection and try again.', action: { label: 'Try again', onClick: () => tenants.refetch() } }
            : null
        }
        filter={{ label: 'Search tenants', placeholder: 'Search by account name', match: (t, q) => t.name.toLowerCase().includes(q) }}
        pageSize={25}
        empty={{ title: 'No tenants yet', message: 'Create the first customer account.', action: { label: 'Create tenant', onClick: () => setCreating(true) } }}
      />

      <CreateTenantDialog open={creating} onOpenChange={setCreating} />
    </section>
  )
}
