const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

/** What waits for an admin (from GET /api/admin/overview), each with the page where it is handled. */
export function attentionItems(data) {
  if (!data) return []
  return [
    { key: 'approvals', n: data.pendingApprovals, text: plural(data.pendingApprovals, 'request to approve', 'requests to approve'), to: '/admin/approvals', tone: 'bg-blue-tint text-blue-ink' },
    { key: 'leads', n: data.leads?.overdue ?? 0, text: plural(data.leads?.overdue ?? 0, 'overdue lead', 'overdue leads'), to: '/admin/leads?tab=overdue', tone: 'bg-danger-bg text-danger' },
    { key: 'usage', n: data.usageWarnings.length, text: `${plural(data.usageWarnings.length, 'business', 'businesses')} at 80% or more`, to: '/admin/usage', tone: 'bg-due-bg text-due-ink' },
    { key: 'activity', n: data.failedDeliveries, text: plural(data.failedDeliveries, 'failed delivery', 'failed deliveries'), to: '/admin/activity?level=error', tone: 'bg-danger-bg text-danger' },
  ].filter((i) => i.n > 0)
}
