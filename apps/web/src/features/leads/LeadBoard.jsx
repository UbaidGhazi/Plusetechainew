import { useState } from 'react'
import { Link } from 'react-router'
import { LEAD_STATUSES } from '@pulse/shared'
import { Avatar, Button, Skeleton } from '../../components/ui/index.js'
import { cx } from '../../lib/cx.js'
import { useLeadColumn } from './api.js'
import { LEAD_CHANNEL_LABELS, LEAD_STATUS_LABELS, formatDate } from './labels.js'
import { StatusMenu } from './StatusMenu.jsx'
import { useChangeStatus } from './useChangeStatus.js'

// The leads as six columns, one per status (Leads page, Board view). Drag a card to another column,
// or use the status menu on the card (keyboard and touch): both save the same way, with Undo.

function LeadCard({ lead, href, saving, onDragStart, onDragEnd }) {
  return (
    <li draggable={!saving} onDragStart={onDragStart} onDragEnd={onDragEnd} className={cx('board-card dash-card relative shrink-0 p-3', saving && 'board-card-moving')}>
      <div className="flex items-start justify-between gap-2">
        {/* The whole card opens the lead; the status menu stays on top. */}
        <Link to={href} draggable={false} className="text-sm font-semibold text-text-strong after:absolute after:inset-0 after:rounded-[14px] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-blue">
          {lead.contact.name}
        </Link>
        <span title={lead.ownerName ?? 'Unassigned'}>
          <Avatar name={lead.ownerName} className="size-7 text-[11px]" />
          <span className="sr-only">Owner: {lead.ownerName ?? 'unassigned'}</span>
        </span>
      </div>
      <p className="mt-0.5 line-clamp-2 text-[13px] text-text-2">{lead.nextAction || lead.request}</p>
      <p className="truncate text-[13px] text-text-2">{lead.businessName}</p>
      <p className="mt-2 flex flex-wrap items-center justify-between gap-1 text-xs">
        <span className="rounded-pill bg-soft-2 px-2 py-0.5 font-medium text-text-2">{LEAD_CHANNEL_LABELS[lead.channel]}</span>
        {lead.dueDate && <span className={cx(lead.overdue ? 'font-semibold text-danger' : 'text-text-2')}>{lead.overdue ? `Overdue, ${formatDate(lead.dueDate)}` : formatDate(lead.dueDate)}</span>}
      </p>
      <div className="relative z-10 mt-2 w-fit">
        <StatusMenu lead={lead} />
      </div>
    </li>
  )
}

function Column({ status, params, listQs, drag, setDrag, moving, onDrop }) {
  const column = useLeadColumn(params, status)
  const [over, setOver] = useState(false)
  const label = LEAD_STATUS_LABELS[status]
  const stay = (column.data?.items ?? []).filter((l) => l.id !== moving?.lead.id)
  const leads = moving?.to === status ? [moving.lead, ...stay] : stay
  const total = column.data?.total
  const accepts = drag && drag.status !== status
  const all = new URLSearchParams(params)
  all.delete('view')
  all.set('status', status)
  return (
    <section
      aria-label={label}
      onDragOver={(e) => {
        if (!accepts) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        if (accepts) onDrop(drag, status)
      }}
      className={cx('board-column flex w-64 shrink-0 flex-col rounded-[14px] bg-soft-2 p-2.5 xl:w-auto xl:min-w-0 xl:flex-1', over && accepts && 'board-column-over')}
    >
      <h2 className="flex items-center justify-between px-1 pb-2.5 font-display text-sm font-bold text-text-strong">
        {label}
        <span className="rounded-pill bg-line-2 px-2 text-xs font-semibold text-text-2">{total ?? '–'}</span>
      </h2>
      {column.isPending && <Skeleton className="h-28 w-full" />}
      {column.isError && (
        <div role="alert" className="space-y-2 p-1 text-sm text-danger">
          <p>We could not load these leads.</p>
          <Button variant="secondary" onClick={() => column.refetch()}>
            Try again
          </Button>
        </div>
      )}
      <ul aria-label={`${label} leads`} className="-m-1 flex max-h-[max(24rem,calc(100dvh-20rem))] min-h-16 flex-1 flex-col gap-2.5 overflow-y-auto p-1">
        {leads.map((l) => (
          <LeadCard
            key={l.id}
            lead={l}
            href={`${l.id}${listQs ? `?${listQs}` : ''}`}
            saving={moving?.lead.id === l.id}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('text/plain', l.ref)
              setDrag(l)
            }}
            onDragEnd={() => setDrag(null)}
          />
        ))}
        {column.data && !leads.length && <li className="p-3 text-center text-[13px] text-text-2">No leads</li>}
      </ul>
      {total > column.data?.items.length && (
        <Link to={`?${all}`} className="mt-2 rounded-control px-1 py-1.5 text-center text-[13px] font-medium text-blue-ink hover:underline">
          Show all {total} in the table
        </Link>
      )}
    </section>
  )
}

export function LeadBoard({ params }) {
  const [drag, setDrag] = useState(null)
  const [moving, setMoving] = useState(null) // { lead, to } while the drop is being saved
  const changeStatus = useChangeStatus()

  async function drop(lead, to) {
    setDrag(null)
    setMoving({ lead, to })
    await changeStatus(lead, to)
    setMoving(null)
  }

  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-2 md:-mx-7 md:px-7">
      <div className="flex min-w-max items-stretch gap-3 xl:min-w-0">
        {LEAD_STATUSES.map((s) => (
          <Column key={s} status={s} params={params} listQs={params.toString()} drag={drag} setDrag={setDrag} moving={moving} onDrop={drop} />
        ))}
      </div>
    </div>
  )
}
