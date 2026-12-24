import { useState } from 'react'
import { Link } from 'react-router'
import { useOverview } from '../../features/app/api.js'
import { IconTile } from '../../features/admin/AgentStat.jsx'
import { QueryState, StateChip } from '../../features/app/parts.jsx'
import { formatDate, LEAD_STATUS_LABELS } from '../../features/leads/labels.js'
import { CHANNEL_KIND_LABELS } from '../../features/admin/labels.js'
import { LineIcon as Icon } from '../../components/LineIcon.jsx'
import { LINE_ICONS as I } from '../../components/lineIcons.js'
import { Avatar } from '../../components/ui/index.js'
import { UiIcon } from '../../components/BrandIcon.jsx'
import { PageHeader } from '../../layouts/PageHeader.jsx'
import { useAuth } from '../../lib/auth.jsx'
import { useTitle } from '../../lib/useTitle.js'
import { cx } from '../../lib/cx.js'

// /app (business dashboard home): lead tiles, then one business at a time as a frosted card in the
// style of the landing page's example dashboard (21 Dec 2026): its details on the left; a summary,
// channels, the next lead due, usage and follow-ups on the right; its latest lead events below.
// Every number comes from the server for this person's businesses.

const TILES = [
  { key: 'new', icon: 'leads', tone: 'blue', label: 'New', to: '?status=new' },
  { key: 'followUpDue', icon: 'bell', tone: 'amber', label: 'Follow-up due', to: '?status=follow_up_due' },
  { key: 'overdue', icon: 'activity', tone: 'sky', label: 'Overdue', to: '?tab=overdue' },
  { key: 'booked', icon: 'approvals', tone: 'green', label: 'Booked', to: '?status=booked' },
]

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const cityOf = (timeZone) => timeZone?.split('/').pop().replaceAll('_', ' ') ?? '—'
const todayIn = (timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone: timeZone ?? undefined }).format(new Date())

/** "12 min ago", "3 hours ago", "Yesterday", else the date. */
function timeAgo(iso, now = Date.now()) {
  const mins = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000))
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${plural(hours, 'hour')} ago`
  if (hours < 48) return 'Yesterday'
  return new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })
}

/** The business in one sentence, from its own numbers (written here, not by an AI). */
function summaryOf(b) {
  const c = b.leadCounts
  const parts = []
  parts.push(c.new ? `${plural(c.new, 'new lead')} waiting` : 'No new leads waiting')
  if (c.overdue) parts.push(`${c.overdue} overdue`)
  if (c.followUpDue) parts.push(`${c.followUpDue} due for follow-up`)
  let text = `${parts.join(', ')}.`
  const usage = usageOf(b)
  if (usage) {
    const pct = Math.round((usage.used / usage.limit) * 100)
    text += ` ${usage.label} at ${pct}% of the plan${pct >= 80 ? ', close to the alert' : ''}.`
  }
  return text
}

function usageOf(b) {
  if (b.voiceMinutesLimit != null) return { label: 'Voice minutes', used: b.voiceMinutesUsed, limit: b.voiceMinutesLimit }
  if (b.chatSessionsLimit != null) return { label: 'Chat sessions', used: b.chatSessionsUsed, limit: b.chatSessionsLimit }
  return null
}

export default function Overview() {
  useTitle('Overview')
  const { me } = useAuth()
  const overview = useOverview()
  const screens = me?.screens ?? []
  const [picked, setPicked] = useState(null)

  return (
    <section aria-labelledby="overview-title" className="space-y-6">
      <PageHeader id="overview-title" title="Overview" description="Today’s leads, what you have used this cycle, and the state of each business." />
      <QueryState query={overview} label="the overview">
        {(data) => {
          const b = data.businesses.find((x) => x.businessId === picked) ?? data.businesses[0]
          return (
            <>
              <ul aria-label="Leads" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {TILES.map((t) => {
                  const body = (
                    <>
                      <span className="flex items-center gap-3 text-sm font-medium text-text-2">
                        <IconTile icon={t.icon} tone={t.tone} className="size-9" />
                        {t.label}
                      </span>{' '}
                      <span className="mt-3 block font-display text-3xl font-bold text-text-strong">
                        {data.counts[t.key]}
                        <span className="sr-only"> leads</span>
                      </span>
                      {t.key === 'overdue' && data.counts.overdue > 0 && <span className="mt-1 block text-xs font-medium text-danger">Overdue</span>}
                    </>
                  )
                  return (
                    <li key={t.key} className="dash-card">
                      {screens.includes('leads') ? (
                        <Link to={`/app/leads${t.to}`} className="block min-h-11 rounded-[14px] p-4 focus-visible:outline-2 focus-visible:outline-blue">
                          {body}
                        </Link>
                      ) : (
                        <div className="p-4">{body}</div>
                      )}
                    </li>
                  )
                })}
              </ul>

              {data.businesses.length > 1 && (
                <div role="group" aria-label="Business" className="flex flex-wrap gap-2">
                  {data.businesses.map((x) => (
                    <button
                      key={x.businessId}
                      type="button"
                      aria-pressed={x.businessId === b.businessId}
                      onClick={() => setPicked(x.businessId)}
                      className={cx(
                        'a-colors inline-flex min-h-11 items-center gap-2 rounded-pill border-[0.5px] px-3.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue',
                        x.businessId === b.businessId ? 'border-navy bg-navy text-white' : 'border-line-2 bg-page text-text hover:bg-soft-2',
                      )}
                    >
                      <Monogram name={x.businessName} className="size-5 text-[9px]" />
                      {x.businessName}
                    </button>
                  ))}
                </div>
              )}

              {b ? (
                <div className="relative">
                  <div aria-hidden="true" className="biz-glow pointer-events-none absolute -inset-6" />
                  <article
                    key={b.businessId}
                    aria-labelledby={`biz-${b.businessId}`}
                    className="biz-in biz-glass relative grid gap-6 rounded-[24px] p-5 md:grid-cols-[17rem_minmax(0,1fr)] md:gap-8 md:p-7 xl:grid-cols-[19rem_minmax(0,1fr)]"
                  >
                    <Profile b={b} screens={screens} />
                    <Highlights b={b} leadsOpen={screens.includes('leads')} />
                  </article>
                </div>
              ) : (
                <p className="text-sm text-text-2">No businesses yet.</p>
              )}
            </>
          )
        }}
      </QueryState>
    </section>
  )
}

/** The business's initials on the brand gradient (businesses have no uploaded logo). */
function Monogram({ name, className }) {
  const letters = name
    .split(/\s+/)
    .filter((w) => /^[a-z0-9]/i.test(w))
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('')
  return (
    <span aria-hidden="true" className={cx('grid shrink-0 place-items-center rounded-[30%] bg-linear-to-br from-blue to-navy font-semibold text-white shadow-[0_6px_16px_-8px_rgb(16_17_18/0.45)]', className)}>
      {letters}
    </span>
  )
}

const ACTIONS = [
  ['leads', '/app/leads', 'Leads', I.task],
  ['calls', '/app/calls', 'Calls', I.chat],
  ['businesses', '/app/businesses', 'Hours and answers', I.note],
  ['settings', '/app/settings', 'Settings', I.more],
]

function Profile({ b, screens }) {
  const actions = ACTIONS.filter(([screen]) => screens.includes(screen))
  const rows = [
    [I.id, 'Business', b.businessName],
    [I.grid, 'Plan', b.planName ?? 'No plan'],
    [I.at, 'Inbox', b.callbackInbox ? <span className="rounded-control border-[0.5px] border-blue/40 px-1.5 py-0.5 text-blue-ink">{b.callbackInbox}</span> : 'Not set'],
    [I.pin, 'Time zone', cityOf(b.timeZone)],
    [I.calendar, 'Cycle', `${formatDate(b.cycleStart)} – ${formatDate(b.cycleEnd)}`],
    [I.people, 'Staff', b.staff?.length ? b.staff.map((n) => n.split(' ')[0]).join(', ') : 'No staff yet'],
    [I.clock, 'Last activity', b.lastActivityAt ? timeAgo(b.lastActivityAt) : 'None yet'],
  ]
  return (
    <div className="min-w-0">
      <Monogram name={b.businessName} className="size-14 text-lg" />
      <h2 id={`biz-${b.businessId}`} className="mt-4 text-2xl font-medium tracking-[-0.02em] text-text-strong">
        {b.businessName}
      </h2>
      {actions.length > 0 && (
        <nav aria-label={`${b.businessName} shortcuts`} className="mt-4 flex flex-wrap gap-2">
          {actions.map(([screen, to, label, d]) => (
            <Link
              key={screen}
              to={screen === 'leads' ? `${to}?businessId=${b.businessId}` : to}
              className="a-colors inline-flex min-h-9 items-center gap-2 rounded-pill border-[0.5px] border-line-3 bg-page px-3.5 text-sm text-text shadow-[0_1px_2px_rgb(16_17_18/0.05)] hover:bg-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
            >
              <Icon d={d} /> {label}
            </Link>
          ))}
        </nav>
      )}
      <h3 className="mt-6 flex items-center gap-1.5 text-sm font-normal text-text-2">
        <Icon d="M4.5 6.5 8 10l3.5-3.5" /> Details
      </h3>
      <dl className="mt-3 space-y-3 text-sm">
        {rows.map(([d, label, value]) => (
          <div key={label} className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-2">
            <dt className="flex items-center gap-2 truncate text-text-2">
              <Icon d={d} /> {label}
            </dt>
            <dd className="truncate text-text-strong">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function Tile({ title, icon, className, children }) {
  return (
    <div className={cx('biz-card rounded-card p-4', className)}>
      <h3 className="flex items-center justify-between text-sm font-normal text-text-2">
        {title}
        <Icon d={icon} />
      </h3>
      <div className="mt-4">{children}</div>
    </div>
  )
}

const BARS = 5

function Highlights({ b, leadsOpen }) {
  const usage = usageOf(b)
  const { open, overdue } = b.leadCounts
  const onTime = open - overdue
  const lit = open ? Math.round((onTime / open) * BARS) : BARS
  const today = todayIn(b.timeZone)
  const leadLink = (id, text) => (leadsOpen && id ? <Link to={`/app/leads/${id}`} className="underline decoration-line-4 underline-offset-2 hover:text-text-strong">{text}</Link> : text)

  return (
    <div className="min-w-0">
      <p className="flex items-center gap-2 font-medium text-text-strong">
        <Icon d={I.grid} /> Highlights
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Tile title="Summary" icon={I.spark} className="biz-summary sm:col-span-2">
          <p className="text-[15px] text-text-strong">{summaryOf(b)}</p>
        </Tile>
        <Tile title="Channels" icon={I.chat}>
          <ul className="flex flex-wrap gap-1.5">
            {b.channels.map((c) => (
              <li key={c.kind}>
                <StateChip label={CHANNEL_KIND_LABELS[c.kind]} state={c.state} />
              </li>
            ))}
            {!b.channels.length && <li className="text-sm text-text-2">None set up yet</li>}
          </ul>
        </Tile>
        <Tile title="Upcoming" icon={I.calendar}>
          {b.upcoming ? (
            <>
              <p className="truncate text-text-strong">{leadLink(b.upcoming.leadId, b.upcoming.title)}</p>
              <p className="truncate text-sm text-text-2">
                {b.upcoming.dueDate === today ? 'Today' : formatDate(b.upcoming.dueDate)}, {b.upcoming.contactName}
              </p>
            </>
          ) : (
            <p className="text-sm text-text-2">Nothing due</p>
          )}
        </Tile>
        {usage && (
          <Tile title={`${usage.label} this cycle`} icon={I.pulse}>
            <p className="text-text-strong">
              <span className="font-mono">{usage.used}</span> <span className="text-sm text-text-2">of {usage.limit}</span>
            </p>
            <div
              role="meter"
              aria-label={usage.label}
              aria-valuemin={0}
              aria-valuemax={usage.limit}
              aria-valuenow={Math.min(usage.used, usage.limit)}
              aria-valuetext={`${usage.used} of ${usage.limit}`}
              className="mt-2 h-1.5 rounded-pill bg-soft-2"
            >
              <div
                className={cx('h-full rounded-pill transition-[width] duration-700', usage.used / usage.limit >= 0.8 ? 'usage-warn bg-due-ink' : 'bg-blue')}
                style={{ width: `${Math.min(100, (usage.used / usage.limit) * 100)}%` }}
              />
            </div>
          </Tile>
        )}
        <Tile title="Follow-up" icon={I.send}>
          <p className="text-text-strong">
            {onTime} <span className="text-sm text-text-2">of {plural(open, 'open lead')} on time</span>
          </p>
          <div aria-hidden="true" className="mt-2 flex gap-1">
            {Array.from({ length: BARS }, (_, i) => (
              <span key={i} className={cx('h-1.5 flex-1 rounded-pill', i < lit ? 'bg-booked-ink' : overdue ? 'bg-due-ink/40' : 'bg-soft-2')} />
            ))}
          </div>
        </Tile>
      </div>

      <h3 className="mt-7 flex items-center gap-2 font-medium text-text-strong">
        <Icon d={I.pulse} /> Activity
      </h3>
      {b.activity?.length ? (
        <ul className="biz-card mt-3 rounded-card px-4">
          {b.activity.map((e, i) => {
            const who = e.actorName ?? 'Assistant'
            const contact = e.contactName ?? 'a customer'
            const [verb, what] =
              e.action === 'lead.created'
                ? ['took a new lead from', contact]
                : e.action === 'lead.assigned'
                  ? ['assigned', `${contact}’s lead to ${e.to ?? 'nobody'}`]
                  : ['marked', `${contact}’s lead ${(LEAD_STATUS_LABELS[e.to] ?? e.to ?? '').toLowerCase()}`]
            return (
              <li key={`${e.at}-${i}`} className={cx('flex items-center gap-3 py-3 text-sm', i > 0 && 'border-t-[0.5px] border-line-3')}>
                {e.actorName ? (
                  <Avatar name={who} className="size-6" />
                ) : (
                  <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center rounded-pill bg-assigned-bg text-assigned-ink">
                    <UiIcon name="bot" className="size-3.5" />
                  </span>
                )}
                <span className="min-w-0 flex-1 line-clamp-2 sm:truncate">
                  <span className="font-medium text-text-strong">{who}</span> <span className="text-text-2">{verb}</span> <span className="text-text">{leadLink(e.leadId, what)}</span>
                </span>
                <span className="shrink-0 text-text-2">{timeAgo(e.at)}</span>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="biz-card mt-3 rounded-card p-4 text-sm text-text-2">No lead activity yet.</p>
      )}
    </div>
  )
}
