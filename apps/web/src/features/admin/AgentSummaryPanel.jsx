import { Link } from 'react-router'
import { EmptyState, ErrorState, Skeleton } from '../../components/ui/index.js'
import { AgentStat } from './AgentStat.jsx'
import { useAgentInsights } from './agentApi.js'

// Website agent tab on Deskavo's own account page (/admin/tenants/:id?tab=agent): the last 30 days
// of its website agent, with links to the full screen and to the leads it made.

const LINK = 'inline-flex min-h-11 items-center text-sm font-medium text-blue-ink underline-offset-4 hover:underline'

export function AgentSummaryPanel({ tenant }) {
  const insights = useAgentInsights(30)
  if (insights.isPending) return <Skeleton className="h-40" />
  if (insights.isError) return <ErrorState title="We could not load the website agent" action={{ label: 'Try again', onClick: () => insights.refetch() }} />
  const d = insights.data
  if (!tenant.businesses.some((b) => b.id === d.businessId)) {
    return <EmptyState title="No website agent" message="The website agent answers for another business." />
  }
  const asked = d.replies.answered + d.replies.recommendations + d.replies.notAnswered
  return (
    <div className="glass-stage space-y-4">
      <p className="text-sm text-text-2">Last 30 days on Deskavo’s website. Every chat counts toward the plan’s chat sessions (Usage tab).</p>
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <AgentStat icon="agent" label="Chats" value={d.chats.total} note={`${d.chats.withRequest} with a request`} />
        <AgentStat icon="approvals" tone="green" label="Questions answered" value={asked ? `${Math.round(((asked - d.replies.notAnswered) / asked) * 100)}%` : '–'} note={`${asked - d.replies.notAnswered} of ${asked}`} />
        <AgentStat icon="users" tone="amber" label="Demo and appointment requests" value={d.requests.demo + (d.requests.appointment ?? 0)} note={`${d.requests.appointment ?? 0} appointments, ${d.requests.person} asked for a person`} />
        <AgentStat icon="leads" tone="sky" label="Became leads" value={d.requests.delivered} note={d.requests.review ? `${d.requests.review} waiting for review` : 'None waiting'} />
      </dl>
      <div className="flex flex-wrap gap-x-6">
        <Link to="/admin/agent" className={LINK}>
          Open the website agent
        </Link>
        <Link to="/admin/leads" className={LINK}>
          See Deskavo’s leads
        </Link>
      </div>
    </div>
  )
}
