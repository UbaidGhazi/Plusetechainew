import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { DONE_STATUSES, LEAD_STATUSES, todayIn } from '@pulse/shared'
import { useToast } from '../../components/ui/index.js'
import { api } from '../../lib/apiClient.js'
import { cx } from '../../lib/cx.js'
import { errorMessage } from '../app/errors.js'
import { LEAD_STATUS_LABELS } from './labels.js'

// Change a lead's status from the table (docs/leads-revenue-agents-plan.md, part 1) without
// opening it. Saved at once through PATCH /api/leads/:id (the API checks the user may change it and
// records it in the lead's history), with an Undo on the toast. A done lead (booked or closed) that
// is opened again and has no due date gets today's date, as open leads need one.

const TONE = {
  new: 'border-blue/30 bg-blue-tint text-blue-ink',
  assigned: 'border-line-3 bg-soft-2 text-text',
  in_progress: 'border-purple/40 bg-purple/10 text-text-strong',
  follow_up_due: 'border-coral/40 bg-coral/10 text-text-strong',
  booked: 'border-mint-2 bg-mint text-booked-ink',
  closed: 'border-line-3 bg-soft text-text-2',
}

const today = () => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone)

export function StatusMenu({ lead }) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const [saving, setSaving] = useState(false)

  async function save(from, status, version) {
    const reopening = DONE_STATUSES.includes(from.status) && !DONE_STATUSES.includes(status) && !from.dueDate
    return api(`/leads/${lead.id}`, { method: 'PATCH', body: { version, status, ...(reopening ? { dueDate: today() } : {}) } })
  }

  async function change(status) {
    if (status === lead.status) return
    setSaving(true)
    try {
      const updated = await save(lead, status, lead.version)
      queryClient.setQueryData(['leads', 'one', updated.id], updated)
      queryClient.invalidateQueries({ queryKey: ['leads', 'list'] })
      queryClient.invalidateQueries({ queryKey: ['leads', 'history', updated.id] })
      const reopened = updated.dueDate && !lead.dueDate
      toast({
        title: `${lead.ref}: ${LEAD_STATUS_LABELS[status]}`,
        description: reopened ? 'Reopened with today as the due date.' : undefined,
        variant: 'success',
        action: {
          label: 'Undo',
          onClick: async () => {
            try {
              const back = await api(`/leads/${lead.id}`, { method: 'PATCH', body: { version: updated.version, status: lead.status } })
              queryClient.setQueryData(['leads', 'one', back.id], back)
              queryClient.invalidateQueries({ queryKey: ['leads', 'list'] })
            } catch (err) {
              toast({ title: 'Could not undo', description: errorMessage(err, 'Open the lead to change it.'), variant: 'error' })
            }
          },
        },
      })
    } catch (err) {
      queryClient.invalidateQueries({ queryKey: ['leads', 'list'] })
      toast({
        title: 'Status not changed',
        description: err?.status === 409 ? 'Someone else changed this lead. The list is refreshed: try again.' : errorMessage(err, 'Try again, or open the lead.'),
        variant: 'error',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <label htmlFor={`status-${lead.id}`} className="sr-only">
        Status of {lead.ref}
      </label>
      <select
        id={`status-${lead.id}`}
        value={lead.status}
        disabled={saving}
        onChange={(e) => change(e.target.value)}
        className={cx(
          'a-colors h-8 cursor-pointer rounded-pill border px-2.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue disabled:opacity-60',
          TONE[lead.status],
        )}
      >
        {LEAD_STATUSES.map((s) => (
          <option key={s} value={s}>
            {LEAD_STATUS_LABELS[s]}
          </option>
        ))}
      </select>
    </>
  )
}
