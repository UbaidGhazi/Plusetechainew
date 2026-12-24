import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, Outlet, useSearchParams } from 'react-router'
import { LEAD_CHANNELS, LEAD_STATUSES, PAGE_SIZE } from '@pulse/shared'
import { Avatar, Button, DataTable, Icon, Segmented } from '../components/ui/index.js'
import { buttonClasses } from '../components/ui/buttonStyles.js'
import { useAuth } from '../lib/auth.jsx'
import { cx } from '../lib/cx.js'
import { leadQueryString, useLeads, useMembers } from '../features/leads/api.js'
import { LEAD_CHANNEL_LABELS, LEAD_STATUS_LABELS, formatDue } from '../features/leads/labels.js'
import { LeadBoard } from '../features/leads/LeadBoard.jsx'
import { NewLeadDialog } from '../features/leads/NewLeadDialog.jsx'
import { StatusMenu } from '../features/leads/StatusMenu.jsx'
import { ICONS } from '../layouts/icons.js'
import { PageHeader } from '../layouts/PageHeader.jsx'

// /app/leads, /leads and /admin/leads (spec 8, 11): the lead table with tabs, filters, search and
// pagination, or the same leads as a board (?view=board) with a column for each status.
// The same screen in each panel; only the heading wording changes. The API decides which leads it holds.
// Every filter lives in the URL, so a view can be bookmarked or shared and the top-bar search
// lands here. The lead detail opens over this page through the nested route (<Outlet />).

const TABS = [
  { key: 'open', label: 'Open', count: (c) => c.open },
  { key: 'overdue', label: 'Overdue', count: (c) => c.overdue },
  { key: 'done', label: 'Done', count: (c) => c.done },
  { key: 'mine', label: 'Mine' },
  { key: 'all', label: 'All', count: (c) => c.open + c.done },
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
  lead_staff: { description: 'Deskavo’s own leads: demo requests and enquiries from the demo agents. Subscribers’ leads are not here.' },
  admin: { description: 'Every lead, Deskavo’s own and each subscriber’s, with who follows up and when.' },
  default: { description: 'Every request from your website, phone line and chat, with who follows up and when.' },
}

/** Underline tabs; the underline slides to the chosen tab (spec 8). */
function Tabs({ value, counts, onChange }) {
  const listRef = useRef(null)
  const lineRef = useRef(null)
  useLayoutEffect(() => {
    const button = listRef.current?.querySelector('[aria-pressed="true"]')
    if (!button || !lineRef.current) return
    lineRef.current.style.width = `${button.offsetWidth}px`
    lineRef.current.style.translate = `${button.offsetLeft}px 0`
  }, [value, counts])
  return (
    <div ref={listRef} role="group" aria-label="Lead views" className="relative flex max-w-full gap-1 overflow-x-auto">
      {TABS.map((t) => (
        <button
          key={t.key}
          type="button"
          aria-pressed={value === t.key}
          onClick={() => onChange(t.key)}
          className={cx(
            'a-colors min-h-11 px-3 text-sm font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue',
            value === t.key ? 'text-text-strong' : 'text-text-2 hover:text-text',
          )}
        >
          {t.label}
          {t.count && counts && (
            <span className={cx('ml-1.5 rounded-pill px-2 py-0.5 text-xs font-semibold', t.key === 'overdue' && counts.overdue ? 'bg-danger-bg text-danger' : 'bg-line-2 text-text-2')}>{t.count(counts)}</span>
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
          'a-colors h-10 field-sizing-content max-w-44 rounded-pill border px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue',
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
      className="relative w-full sm:w-52"
    >
      <label htmlFor="lead-search" className="sr-only">
        Search by reference, name, email, phone or request
      </label>
      <Icon name="search" className="pointer-events-none absolute top-3 left-3 size-4 text-text-2" />
      <input
        id="lead-search"
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Search leads"
        className="a-colors h-10 w-full rounded-[10px] border border-line-4 bg-page pr-3 pl-9 text-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue"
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

  const view = params.get('view') === 'board' ? 'board' : 'table'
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
  const clearFilters = () => setParams(new URLSearchParams(view === 'board' ? { view } : {}), { replace: true })

  const columns = [
    {
      key: 'lead',
      header: 'Lead',
      render: (l) => (
        // The link is the lead's number; it covers the name and picture too.
        <span className="relative flex min-w-0 items-center gap-3">
          <Avatar name={l.contact.name} className="size-9" />
          <span className="block min-w-0">
            <span className="block font-semibold text-text-strong">{l.contact.name}</span>
            <Link to={`${l.id}${listQs ? `?${listQs}` : ''}`} className="text-[13px] whitespace-nowrap text-text-2 underline-offset-4 after:absolute after:inset-0 hover:text-blue-ink hover:underline">
              {l.ref}
            </Link>
          </span>
        </span>
      ),
    },
    { key: 'request', header: 'Request', className: 'max-w-72', render: (l) => <span className="line-clamp-2">{l.request}</span> },
    ...(manyBusinesses || user?.role === 'admin' ? [{ key: 'business', header: 'Business', render: (l) => l.businessName }] : []),
    { key: 'channel', header: 'Source', render: (l) => LEAD_CHANNEL_LABELS[l.channel] },
    { key: 'status', header: 'Status', render: (l) => <StatusMenu lead={l} /> },
    { key: 'owner', header: 'Owner', render: (l) => l.ownerName ?? <span className="text-text-2">Unassigned</span> },
    {
      key: 'dueDate',
      header: 'Due',
      render: (l) => (
        <span className={cx('whitespace-nowrap', l.overdue && 'font-semibold text-danger')}>
          {l.overdue && (
            <>
              <span className="sr-only">Overdue</span>{' '}
            </>
          )}
          {formatDue(l)}
        </span>
      ),
    },
  ]

  return (
    <section aria-labelledby="leads-title" className="space-y-5">
      <PageHeader
        id="leads-title"
        title="Leads"
        description={header.description}
        actions={
          <>
            <Segmented label="Show leads as" value={view} onChange={(v) => update({ view: v === 'board' ? 'board' : '' })} options={[['table', 'Table', ICONS.list], ['board', 'Board', ICONS.board]]} />
            <a href={`/api/leads/export${exportQs ? `?${exportQs}` : ''}`} download aria-label="Export CSV" className={buttonClasses({ variant: 'secondary' })}>
              <Icon name="download" />
              Export
            </a>
            <Button onClick={() => setCreating(true)}>
              <Icon name="plus" />
              New lead
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        {view === 'table' && <Tabs value={tab} counts={leads.data?.counts} onChange={(t) => update({ tab: t === defaultTab(params) ? '' : t })} />}

        <div className="flex w-full flex-wrap items-center gap-2 xl:w-auto">
          <SearchBox key={params.get('q') ?? ''} initial={params.get('q') ?? ''} onSearch={(q) => q !== (params.get('q') ?? '') && update({ q })} />
          {view === 'table' && (
            <FilterSelect id="filter-status" label="Status" value={params.get('status') ?? ''} onChange={(v) => update({ status: v })}>
              <option value="">Status</option>
              {LEAD_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {LEAD_STATUS_LABELS[s]}
                </option>
              ))}
            </FilterSelect>
          )}
          <FilterSelect id="filter-owner" label="Owner" value={params.get('owner') ?? ''} onChange={(v) => update({ owner: v })}>
            <option value="">Owner</option>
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
            <option value="">Source</option>
            {LEAD_CHANNELS.map((c) => (
              <option key={c} value={c}>
                {LEAD_CHANNEL_LABELS[c]}
              </option>
            ))}
          </FilterSelect>
          {manyBusinesses && (
            <FilterSelect id="filter-business" label="Business" value={params.get('businessId') ?? ''} onChange={(v) => update({ businessId: v })}>
              <option value="">Business</option>
              {businesses.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </FilterSelect>
          )}
          {FILTER_KEYS.some((k) => params.get(k)) && (
            <button type="button" onClick={clearFilters} className="a-fade min-h-10 px-2 text-sm font-medium text-blue-ink underline-offset-4 hover:underline">
              Clear filters
            </button>
          )}
        </div>
      </div>

      {view === 'board' ? (
        <LeadBoard params={params} />
      ) : (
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
          getRowClassName={(l) => (previousVisit && l.createdAt > previousVisit ? 'a-new-row' : '')}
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
      )}

      <NewLeadDialog open={creating} onOpenChange={setCreating} />
      <Outlet />
    </section>
  )
}
