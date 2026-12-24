import { useState } from 'react'
import { LEAD_STATUSES } from '@pulse/shared'
import { cx } from '../../lib/cx.js'
import { LEAD_STATUS_LABELS } from './labels.js'
import { useChangeStatus } from './useChangeStatus.js'

// The status of a lead as a small menu, in the table and on the board's cards.

const TONE = {
  new: 'bg-blue-tint text-blue-ink',
  assigned: 'bg-assigned-bg text-assigned-ink',
  in_progress: 'bg-soft-2 text-text-2',
  follow_up_due: 'bg-due-bg text-due-ink',
  booked: 'bg-mint text-booked-ink',
  closed: 'bg-soft-2 text-text-2',
}

export function StatusMenu({ lead }) {
  const changeStatus = useChangeStatus()
  const [saving, setSaving] = useState(false)

  async function change(status) {
    setSaving(true)
    await changeStatus(lead, status)
    setSaving(false)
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
          'a-colors h-7 max-w-full field-sizing-content cursor-pointer appearance-none rounded-pill px-3 text-xs font-semibold hover:ring-1 hover:ring-current focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue disabled:opacity-60',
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
