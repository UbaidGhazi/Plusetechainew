// Readable ink-on-tint pairs from spec section 4. Status always shows its text label too.
export const STATUS_CLASSES = {
  New: 'bg-blue-tint text-blue-ink',
  Assigned: 'bg-assigned-bg text-assigned-ink',
  'Follow-up due': 'bg-due-bg text-due-ink',
  Booked: 'bg-mint text-booked-ink',
  Closed: 'bg-soft-2 text-text-2',
  Overdue: 'bg-danger-bg text-danger',
}

export const STATUSES = Object.keys(STATUS_CLASSES)
