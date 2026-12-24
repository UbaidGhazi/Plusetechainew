import { useState } from 'react'
import { Link } from 'react-router'
import { LEAD_CHANNELS, LEAD_STATUSES, addDays, formatCad } from '@pulse/shared'
import { Icon, Segmented } from '../../components/ui/index.js'
import { cx } from '../../lib/cx.js'
import { Card } from '../app/parts.jsx'
import { LEAD_CHANNEL_LABELS, LEAD_STATUS_LABELS, formatDate } from '../leads/labels.js'
import { attentionItems } from './attention.js'

// The cards around the revenue chart on /admin: headline figures against last month, this week's
// follow-ups, this month's leads as a circle, what needs attention, and revenue by plan.

const RING = 2 * Math.PI * 26
const percent = (part, all) => (all ? Math.round((part / all) * 100) : 0)

/** "▲ 8%" (or, with another unit, the plain difference) against last month; nothing when there is nothing to compare. */
function Change({ now, before, unit = '%' }) {
  const diff = unit === '%' ? (before ? Math.round(((now - before) / before) * 100) : 0) : now - before
  if (!diff) return null
  return (
    <span className={cx('rounded-pill px-2 py-0.5 text-xs font-semibold', diff > 0 ? 'bg-mint text-booked-ink' : 'bg-danger-bg text-danger')}>
      <span aria-hidden="true">{diff > 0 ? '▲' : '▼'}</span>
      <span className="sr-only">{diff > 0 ? 'up' : 'down'}</span> {Math.abs(diff)}
      {unit}
    </span>
  )
}

function Figure({ icon, label, value, change, note, to, children }) {
  return (
    <li className="dash-card relative flex items-center justify-between gap-3 p-5">
      <div className="min-w-0">
        <p className="flex items-center gap-2.5 text-[13px] font-semibold text-text-2">
          <span className="grid size-8 place-items-center rounded-[9px] bg-blue text-white">
            <Icon name={icon} className="size-4" />
          </span>
          {/* The whole card is the link's target. */}
          <Link to={to} className="after:absolute after:inset-0 after:rounded-[14px] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-blue">
            {label}
          </Link>
        </p>
        <p className="mt-2.5 flex flex-wrap items-center gap-2">
          <span className="font-display text-[28px] leading-none font-bold text-text-strong">{value}</span>
          {change}
        </p>
        <p className="mt-2 text-[13px] text-text-2">{note}</p>
      </div>
      {children}
    </li>
  )
}

export function Figures({ data }) {
  const { leads, revenue } = data
  const rate = percent(leads.bookedThisMonth, leads.thisMonth)
  const lastRate = percent(leads.bookedLastMonth, leads.lastMonth)
  const lastMrr = revenue.monthly.at(-2)?.mrrCents ?? 0
  return (
    <ul aria-label="Summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Figure icon="leads" label="Leads this month" to="/admin/leads?tab=all" value={leads.thisMonth} change={<Change now={leads.thisMonth} before={leads.lastMonth} unit="" />} note={`${leads.lastMonth} last month`} />
      <Figure
        icon="approvals"
        label="Booked rate"
        to="/admin/leads?status=booked"
        value={`${rate}%`}
        change={leads.lastMonth > 0 && <Change now={rate} before={lastRate} unit=" pts" />}
        note={`${leads.bookedThisMonth} of ${leads.thisMonth} leads`}
      >
        <svg viewBox="0 0 64 64" className="size-16 shrink-0" aria-hidden="true">
          <circle cx="32" cy="32" r="26" fill="none" stroke="var(--track)" strokeWidth="8" />
          {rate > 0 && (
            <circle className="chart-arc" cx="32" cy="32" r="26" fill="none" stroke="var(--chart-1)" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(rate / 100) * RING} ${RING}`} transform="rotate(-90 32 32)" />
          )}
        </svg>
      </Figure>
      <Figure icon="dollar" label="Monthly revenue" to="/admin/plans" value={formatCad(revenue.mrrCents)} change={<Change now={revenue.mrrCents} before={lastMrr} />} note={`${formatCad(lastMrr)} last month`} />
      <Figure icon="businesses" label="Paying businesses" to="/admin/tenants" value={revenue.payingBusinesses} note={`${revenue.newThisMonth} new ${revenue.newThisMonth === 1 ? 'account' : 'accounts'} this month`} />
    </ul>
  )
}

/** This week, Sunday to Saturday: choose a day to see whose follow-up is due. */
export function FollowUps({ followUps }) {
  const { today, start, items } = followUps
  const [day, setDay] = useState(today)
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i))
  const due = items.filter((l) => l.dueDate === day)
  const part = (date, options) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-CA', { ...options, timeZone: 'UTC' })
  return (
    <Card title="Follow-ups" actions={<span className="text-[13px] text-text-2">{part(day, { month: 'long' })}</span>}>
      <div role="group" aria-label="Day" className="grid grid-cols-7 gap-1">
        {days.map((d) => {
          const n = items.filter((l) => l.dueDate === d).length
          return (
            <button
              key={d}
              type="button"
              aria-pressed={d === day}
              onClick={() => setDay(d)}
              className={cx(
                'a-colors relative flex flex-col items-center rounded-[10px] py-2 text-[13px] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue',
                d === day ? 'bg-navy text-white' : 'text-text-2 hover:bg-soft-2',
              )}
            >
              {part(d, { weekday: 'short' }).replace('.', '')}
              <span className={cx('font-semibold', d !== day && 'text-text-strong')}>{Number(d.slice(8))}</span>
              <span className="sr-only">, {n} due</span>
              <span className={cx('mt-1 size-1.5 rounded-pill', n === 0 ? 'bg-transparent' : d === day ? 'bg-white' : 'bg-blue')} />
            </button>
          )
        })}
      </div>
      <ul aria-label={`Follow-ups due ${formatDate(day)}`} className="mt-4 max-h-72 space-y-2.5 overflow-y-auto">
        {due.map((l) => (
          <li key={l.id}>
            <Link to={`/admin/leads/${l.id}`} className="a-colors block rounded-[10px] bg-soft-2 p-3 text-[13px] text-text-2 hover:bg-line-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue">
              <span className="block text-sm font-semibold text-text-strong">{l.contactName}</span>
              <span className="block truncate">{l.what}</span>
              <span className="block truncate">{l.businessName}</span>
            </Link>
          </li>
        ))}
        {!due.length && <li className="rounded-[10px] bg-soft-2 p-4 text-center text-sm text-text-2">Nothing due {day === today ? 'today' : 'on this day'}.</li>}
      </ul>
    </Card>
  )
}

const R = 62
const ROUND = 2 * Math.PI * R
const VIEWS = {
  status: { keys: LEAD_STATUSES, labels: LEAD_STATUS_LABELS, field: 'byStatus' },
  channel: { keys: LEAD_CHANNELS, labels: LEAD_CHANNEL_LABELS, field: 'byChannel' },
}

/** This month's leads as a circle, by status or by source. Each kind always keeps its colour. */
export function LeadCircle({ leads }) {
  const [view, setView] = useState('status')
  const [on, setOn] = useState(null)
  const { keys, labels, field } = VIEWS[view]
  const counts = keys.map((key) => leads[field][key] ?? 0)
  const sum = (list) => list.reduce((a, b) => a + b, 0)
  const total = sum(counts)
  const parts = keys.map((key, i) => ({ key, n: counts[i], label: labels[key], color: `var(--chart-${i + 1})`, start: sum(counts.slice(0, i)) }))
  const shown = parts.find((p) => p.key === on)
  const arc = (n) => (total ? (n / total) * ROUND : 0)
  return (
    <Card title="Leads this month">
      <Segmented
        label="Show leads by"
        value={view}
        onChange={(v) => {
          setView(v)
          setOn(null)
        }}
        options={[['status', 'Status'], ['channel', 'Source']]}
        className="w-full"
      />
      <div className="mt-5 flex flex-wrap items-center justify-center gap-4" onMouseLeave={() => setOn(null)}>
        <div className="relative size-36 shrink-0">
          <svg viewBox="0 0 160 160" aria-hidden="true">
            <g transform="rotate(-90 80 80)">
              {!total && <circle cx="80" cy="80" r={R} fill="none" stroke="var(--track)" strokeWidth="20" />}
              {parts.map((p) => {
                const length = Math.max(0, arc(p.n) - (p.n < total ? 2 : 0)) // a 2px gap between parts
                return (
                  <circle
                    key={p.key}
                    className="chart-arc"
                    cx="80"
                    cy="80"
                    r={R}
                    fill="none"
                    stroke={p.color}
                    strokeWidth={on === p.key ? 25 : 20}
                    strokeDasharray={`${length} ${ROUND - length}`}
                    strokeDashoffset={-arc(p.start)}
                    pointerEvents={p.n ? 'stroke' : 'none'}
                    onMouseEnter={() => setOn(p.key)}
                  />
                )
              })}
            </g>
          </svg>
          <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
            <span className="font-display text-[28px] leading-none font-bold text-text-strong">{shown ? shown.n : total}</span>
            <span className="mt-1 max-w-24 text-[13px] text-text-2">{shown ? shown.label : total === 1 ? 'lead' : 'leads'}</span>
          </div>
        </div>
        <ul aria-label={view === 'status' ? 'Leads by status' : 'Leads by source'} className="min-w-36 flex-1">
          {parts.map((p) => (
            <li key={p.key}>
              <Link
                to={`/admin/leads?tab=all&${view}=${p.key}`}
                onMouseEnter={() => setOn(p.key)}
                onFocus={() => setOn(p.key)}
                onBlur={() => setOn(null)}
                className={cx('a-colors flex items-center gap-2.5 rounded-[7px] px-2 py-1 text-[13px] text-text focus-visible:outline-2 focus-visible:outline-blue', on === p.key && 'bg-soft-2')}
              >
                <span aria-hidden="true" className="size-2.5 rounded-[3px]" style={{ background: p.color }} />
                {p.label}
                <span className="ml-auto font-semibold text-text-strong">{p.n}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  )
}

export function NeedsAttention({ data }) {
  const items = attentionItems(data)
  return (
    <Card title="Needs attention">
      {items.length ? (
        <ul aria-label="Needs attention" className="space-y-2">
          {items.map((i) => (
            <li key={i.key}>
              <Link to={i.to} className="a-colors flex items-center gap-3 rounded-[10px] border border-line-2 p-2.5 text-sm hover:bg-soft-2 focus-visible:outline-2 focus-visible:outline-blue">
                <span className={cx('grid size-8 shrink-0 place-items-center rounded-[9px]', i.tone)}>
                  <Icon name={i.key} className="size-4" />
                </span>
                <span className="font-semibold text-text-strong">{i.text}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-text-2">Nothing is waiting for you.</p>
      )}
    </Card>
  )
}

export function RevenueByPlan({ byPlan }) {
  const max = Math.max(1, ...byPlan.map((p) => p.mrrCents))
  return (
    <Card title="Revenue by plan">
      {byPlan.length ? (
        <ul className="space-y-4">
          {byPlan.map((p) => (
            <li key={p.planCode}>
              <p className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-text">{p.planName}</span>
                <span className="font-semibold text-text-strong">{formatCad(p.mrrCents)}</span>
              </p>
              <span aria-hidden="true" className="mt-1.5 block h-2 overflow-hidden rounded-pill" style={{ background: 'var(--track)' }}>
                <span className="chart-meter block h-full rounded-pill" style={{ width: `${(p.mrrCents / max) * 100}%`, background: 'var(--chart-1)' }} />
              </span>
              <p className="mt-1 text-xs text-text-2">
                {p.businesses} {p.businesses === 1 ? 'business' : 'businesses'}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-text-2">No paying accounts yet.</p>
      )}
    </Card>
  )
}
