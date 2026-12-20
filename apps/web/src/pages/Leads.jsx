import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, Outlet, useSearchParams } from 'react-router'
import { LEAD_CHANNELS, LEAD_STATUSES, PAGE_SIZE } from '@pulse/shared'
import { Button, DataTable, StatusBadge } from '../components/ui/index.js'
import { buttonClasses } from '../components/ui/buttonStyles.js'
import { useAuth } from '../lib/auth.jsx'
import { cx } from '../lib/cx.js'
import { leadQueryString, useLeads, useMembers } from '../features/leads/api.js'
import { LEAD_CHANNEL_LABELS, LEAD_STATUS_LABELS, formatDate } from '../features/leads/labels.js'
import { NewLeadDialog } from '../features/leads/NewLeadDialog.jsx'
import { StatusMenu } from '../features/leads/StatusMenu.jsx'
import { PageHeader } from '../layouts/PageHeader.jsx'

// /app/leads, /leads and /admin/leads (spec 8, 11): summary tiles, tabs, filters, search, the lead table and pagination.
// The same screen in each panel; only the heading wording changes. The API decides which leads it holds.
// Every filter lives in the URL, so a view can be bookmarked or shared and the top-bar search
// lands here. The lead detail opens over this page through the nested route (<Outlet />).

const TILES = [
  { key: 'open', label: 'Open', tint: 'price-blue' },
  { key: 'inProgress', label: 'In progress', tint: 'price-lilac' },
  { key: 'overdue', label: 'Overdue', tint: 'price-peach' },
  { key: 'done', label: 'Done', tint: 'dash-tile-mint' },
]
const TABS = [
  { key: 'open', label: 'Open' },
  { key: 'overdue', label: 'Overdue' },
  { key: 'done', label: 'Done' },
  { key: 'mine', label: 'Mine' },
  { key: 'all', label: 'All' },
]
// Open is the default view; a status filter (from a dashboard tile, say) shows every lead with it.
const defaultTab = (params) => (params.get('status') ? 'all' : 'open')

/** The URL's params with the view the page shows, so the API gets the default view too. */
function withTab(params, tab) {
  const next = new URLSearchParams(params)
  next.set('tab', tab)
  return next
}
const FILTER_KEYS = ['status', 'owner', 'channel', 'businessId', 'q']

const HEADERS = {
  lead_staff: { eyebrow: 'Lead panel', description: 'Deskavo’s own leads: demo requests and enquiries from the demo agents. Subscribers’ leads are not here.' },
  admin: { eyebrow: 'Admin panel', description: 'Every lead, Deskavo’s own and each subscriber’s, with who follows up and when.' },
  default: { eyebrow: 'Dashboard', description: 'Every request from your website, phone line and chat, with who follows up and when.' },
}

function SummaryTiles({ counts }) {
  return (
    <ul aria-label="Lead summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {TILES.map((t, i) => (
        <li key={t.key} className={cx('dash-tile a-reveal rounded-[14px] p-4', t.tint)} style={{ '--i': i }}>
          <p className="text-sm text-text-2">{t.label}</p>
          <p className={cx('mt-2 font-mono text-3xl font-semibold', t.key === 'overdue' && counts?.overdue ? 'text-danger' : 'text-text-strong')}>
            {counts ? counts[t.key] : '–'}
          </p>
        </li>
      ))}
    </ul>
  )
}

/** Underline tabs; the underline slides to the chosen tab (spec 8). */
function Tabs({ value, overdueCount, onChange }) {
  const listRef = useRef(null)
  const lineRef = useRef(null)
  useLayoutEffect(() => {
    const button = listRef.current?.querySelector('[aria-pressed="true"]')
    if (!button || !lineRef.current) return
    lineRef.current.style.width = `${button.offsetWidth}px`
    lineRef.current.style.translate = `${button.offsetLeft}px 0`
  }, [value, overdueCount])
  return (
    <div ref={listRef} role="group" aria-label="Lead views" className="relative flex gap-1 border-b border-line-1">
      {TABS.map((t) => (
        <button
          key={t.key}
          type="button"
          aria-pressed={value === t.key}
          onClick={() => onChange(t.key)}
          className={cx(
            'a-colors min-h-11 px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-blue',
            value === t.key ? 'text-text-strong' : 'text-text-2 hover:text-text',
          )}
        >
          {t.label}
          {t.key === 'overdue' && overdueCount != null && (
            <span className="ml-1.5 rounded-pill bg-danger-bg px-1.5 py-0.5 font-mono text-xs text-danger">{overdueCount}</span>
          )}
        </button>
      ))}
      <span
        ref={lineRef}
        aria-hidden="true"
        className="absolute bottom-0 left-0 h-0.5 bg-blue transition-[translate,width] duration-300 ease-[var(--ease-standard)]"
      />
    </div>
  )
}

function FilterSelect({ id, label, value, onChange, children }) {
  return (
    <div className="a-fade">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cx(
          'a-colors h-10 rounded-pill border px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue',
          value ? 'border-blue bg-blue-tint text-blue-ink' : 'border-line-2 bg-page text-text',
        )}
      >
        {children}
      </select>
    </div>
  )
}

/** Search box; waits for a pause in typing before updating the URL. */
function SearchBox({ initial, onSearch }) {
  const [value, setValue] = useState(initial)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const id = setTimeout(() => onSearch(value.trim()), 300)
    return () => clearTimeout(id)
  }, [value, onSearch])
  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault()
        onSearch(value.trim())
      }}
      className="w-full sm:max-w-xs"
    >
      <label htmlFor="lead-search" className="sr-only">
        Search by reference, name, email, phone or request
      </label>
      <input
        id="lead-search"
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Search reference, name, email, phone"
        className="a-colors h-10 w-full rounded-control border border-input-line bg-page px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue"
      />
    </form>
  )
}

/** When the user last opened this page, so leads that arrived since then get a short tint. */
function usePreviousVisit(userId) {
  const key = `pulse:leads-visit:${userId}`
  const [previous] = useState(() => sessionStorage.getItem(key))
  useEffect(() => {
    sessionStorage.setItem(key, new Date().toISOString())
  }, [key])
  return previous
}

export default function Leads() {
  const [params, setParams] = useSearchParams()
  const { me, user } = useAuth()
  const tab = params.get('tab') ?? defaultTab(params)
  const leads = useLeads(withTab(params, tab))
  const members = useMembers()
  const previousVisit = usePreviousVisit(user?.id)
  const [creating, setCreating] = useState(false)

  const page = Number(params.get('page') ?? 1)
  const businesses = me?.businesses ?? []
  const manyBusinesses = businesses.length > 1
  const filtered = FILTER_KEYS.some((k) => params.get(k)) || tab !== defaultTab(params)
  const header = HEADERS[user?.role] ?? HEADERS.default
  const exportQs = leadQueryString(params, { page: false })
  const listQs = leadQueryString(params)

  const update = (changes) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    if (!('page' in changes)) next.delete('page')
    setParams(next, { replace: true })
  }
  const clearFilters = () => setParams(new URLSearchParams(), { replace: true })

  const columns = [
    {
      key: 'ref',
      header: 'ID',
      render: (l) => (
        <Link to={`${l.id}${listQs ? `?${listQs}` : ''}`} className="font-mono font-medium text-blue-ink underline-offset-4 hover:underline">
          {l.ref}
        </Link>
      ),
    },
    ...(manyBusinesses || user?.role === 'admin' ? [{ key: 'business', header: 'Business', render: (l) => l.businessName }] : []),
    { key: 'channel', header: 'Channel', render: (l) => LEAD_CHANNEL_LABELS[l.channel] },
    {
      key: 'contact',
      header: 'Contact',
      render: (l) => (
        <span className="block min-w-0">
          <span className="block font-medium">{l.contact.name}</span>
          <span className="block truncate text-xs text-text-2">{l.contact.email ?? l.contact.phone}</span>
        </span>
      ),
    },
    { key: 'request', header: 'Request', className: 'max-w-64', render: (l) => <span className="line-clamp-2">{l.request}</span> },
    { key: 'owner', header: 'Owner', render: (l) => l.ownerName ?? <span className="text-text-2">Unassigned</span> },
    {
      key: 'status',
      header: 'Status',
      render: (l) => (
        <span className="flex flex-wrap gap-1">
          {l.overdue && <StatusBadge status="Overdue" />}
          <StatusMenu lead={l} />
        </span>
      ),
    },
    { key: 'nextAction', header: 'Next action', render: (l) => l.nextAction ?? '—' },
    {
      key: 'dueDate',
      header: 'Due date',
      render: (l) => <span className={cx('whitespace-nowrap font-mono', l.overdue && 'font-semibold text-danger')}>{formatDate(l.dueDate)}</span>,
    },
  ]

  return (
    <section aria-labelledby="leads-title" className="space-y-6">
      <PageHeader
        id="leads-title"
        title="Leads"
        eyebrow={header.eyebrow}
        description={header.description}
        tint="price-blue"
        actions={
          <>
            <a href={`/api/leads/export${exportQs ? `?${exportQs}` : ''}`} download className={buttonClasses({ variant: 'secondary' })}>
              Export CSV
            </a>
            <Button onClick={() => setCreating(true)}>New lead</Button>
          </>
        }
      />

      <SummaryTiles counts={leads.data?.counts} />

      <Tabs value={tab} overdueCount={leads.data?.counts.overdue} onChange={(t) => update({ tab: t === defaultTab(params) ? '' : t })} />

      <div className="flex flex-wrap items-center gap-2">
        <SearchBox key={params.get('q') ?? ''} initial={params.get('q') ?? ''} onSearch={(q) => q !== (params.get('q') ?? '') && update({ q })} />
        <FilterSelect id="filter-status" label="Status" value={params.get('status') ?? ''} onChange={(v) => update({ status: v })}>
          <option value="">Any status</option>
          {LEAD_STATUSES.map((s) => (
            <option key={s} value={s}>
              {LEAD_STATUS_LABELS[s]}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect id="filter-owner" label="Owner" value={params.get('owner') ?? ''} onChange={(v) => update({ owner: v })}>
          <option value="">Any owner</option>
          <option value="me">Me</option>
          <option value="none">Unassigned</option>
          {(members.data ?? [])
            .filter((m) => m.id !== user?.id)
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
        </FilterSelect>
        <FilterSelect id="filter-channel" label="Channel" value={params.get('channel') ?? ''} onChange={(v) => update({ channel: v })}>
          <option value="">Any channel</option>
          {LEAD_CHANNELS.map((c) => (
            <option key={c} value={c}>
              {LEAD_CHANNEL_LABELS[c]}
            </option>
          ))}
        </FilterSelect>
        {manyBusinesses && (
          <FilterSelect id="filter-business" label="Business" value={params.get('businessId') ?? ''} onChange={(v) => update({ businessId: v })}>
            <option value="">All businesses</option>
            {businesses.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </FilterSelect>
        )}
        {filtered && (
          <button type="button" onClick={clearFilters} className="a-fade min-h-10 px-2 text-sm font-medium text-blue-ink underline-offset-4 hover:underline">
            Clear filters
          </button>
        )}
      </div>

      <DataTable
        caption="Leads"
        columns={columns}
        rows={leads.data?.items ?? []}
        loading={leads.isPending}
        error={
          leads.isError
            ? { title: 'We could not load your leads', message: 'Check your connection and try again.', action: { label: 'Try again', onClick: () => leads.refetch() } }
            : null
        }
        getRowClassName={(l) => cx(l.overdue && 'bg-danger-bg/40', previousVisit && l.createdAt > previousVisit && 'a-new-row')}
        pageSize={PAGE_SIZE}
        page={page}
        totalRows={leads.data?.total ?? 0}
        onPageChange={(p) => update({ page: p > 1 ? String(p) : '' })}
        empty={
          filtered
            ? { title: 'No leads match these filters', message: 'Try another view, or clear the filters.', action: { label: 'Clear filters', onClick: clearFilters } }
            : {
                title: 'No leads yet',
                message: 'Leads arrive here from your website form, phone line and chat. You can also add one yourself with New lead.',
                action: { label: 'New lead', onClick: () => setCreating(true) },
              }
        }
      />

      <NewLeadDialog open={creating} onOpenChange={setCreating} />
      <Outlet />
    </section>
  )
}
