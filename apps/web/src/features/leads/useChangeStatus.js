import { useQueryClient } from '@tanstack/react-query'
import { DONE_STATUSES, todayIn } from '@pulse/shared'
import { useToast } from '../../components/ui/index.js'
import { api } from '../../lib/apiClient.js'
import { errorMessage } from '../app/errors.js'
import { LEAD_STATUS_LABELS } from './labels.js'

// Change a lead's status from the table or the board (docs/leads-revenue-agents-plan.md, part 1)
// without opening it. Saved at once through PATCH /api/leads/:id (the API checks the user may change
// it and records it in the lead's history), with an Undo on the toast. A done lead (booked or
// closed) that is opened again and has no due date gets today's date, as open leads need one.

const today = () => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone)

/** changeStatus(lead, status): resolves when it is saved, or refused with a message, and the lists are fresh. */
export function useChangeStatus() {
  const queryClient = useQueryClient()
  const toast = useToast()
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['leads', 'list'] })

  return async function changeStatus(lead, status) {
    if (status === lead.status) return
    const reopening = DONE_STATUSES.includes(lead.status) && !DONE_STATUSES.includes(status) && !lead.dueDate
    try {
      const updated = await api(`/leads/${lead.id}`, { method: 'PATCH', body: { version: lead.version, status, ...(reopening ? { dueDate: today() } : {}) } })
      queryClient.setQueryData(['leads', 'one', updated.id], updated)
      queryClient.invalidateQueries({ queryKey: ['leads', 'history', updated.id] })
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] })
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
              refresh()
            } catch (err) {
              toast({ title: 'Could not undo', description: errorMessage(err, 'Open the lead to change it.'), variant: 'error' })
            }
          },
        },
      })
      await refresh()
    } catch (err) {
      toast({
        title: 'Status not changed',
        description: err?.status === 409 ? 'Someone else changed this lead. The list is refreshed: try again.' : errorMessage(err, 'Try again, or open the lead.'),
        variant: 'error',
      })
      await refresh()
    }
  }
}
