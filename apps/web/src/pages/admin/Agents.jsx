import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { Icon } from '../../components/ui/index.js'
import { IconTile } from '../../features/admin/AgentStat.jsx'
import { QueryState } from '../../features/app/parts.jsx'
import { api } from '../../lib/apiClient.js'
import { PageHeader } from '../../layouts/PageHeader.jsx'
import { useTitle } from '../../lib/useTitle.js'

// /admin/agents (docs/leads-revenue-agents-plan.md, part 3): the three agents side by side: who has
// them on their plan, who used them in the last 7 days, this month's use and leads. Each card opens
// the agent's own page. Admins only; the API checks.

const LOOK = {
  website: { icon: 'agent', tone: 'blue' },
  whatsapp: { icon: 'whatsapp', tone: 'green' },
  voice: { icon: 'voice', tone: 'amber' },
}

/** The agent's main figure this month, then the smaller ones. */
function usageLines(a) {
  if (a.key === 'website') return [['Chats this month', a.chatsThisMonth]]
  if (a.key === 'whatsapp') return [['Conversations this month', a.conversationsThisMonth]]
  return [
    ['Calls this month', a.callsThisMonth],
    ['Call minutes this month', a.minutesThisMonth],
    ['AI cost (est.)', `US$${Number(a.estimatedCostUsd ?? 0).toFixed(2)}`],
  ]
}

function AgentCard({ a }) {
  const [[mainLabel, main], ...rest] = usageLines(a)
  return (
    <li className="dash-card glass-lift">
      <Link to={a.detail} className="flex h-full flex-col rounded-[20px] p-6 focus-visible:outline-2 focus-visible:outline-blue">
        <div className="flex items-center gap-3">
          <IconTile {...LOOK[a.key]} className="size-12 rounded-[14px]" />
          <h2 className="font-display text-lg font-bold text-text-strong">{a.name}</h2>
        </div>
        <dl className="mt-6">
          <div className="flex flex-col-reverse">
            <dt className="mt-1 text-sm text-text-2">{mainLabel}</dt>
            <dd className="font-display text-5xl font-bold text-text-strong">{main ?? 0}</dd>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-3">
            {[['On a plan', a.businesses], ['Active, 7 days', a.activeLast7Days]].map(([k, v]) => (
              <div key={k} className="glass-inset flex flex-col-reverse px-3.5 py-3">
                <dt className="text-xs text-text-2">{k}</dt>
                <dd className="font-display text-xl font-bold text-text-strong">
                  {v}
                  <span className="sr-only"> businesses</span>
                </dd>
              </div>
            ))}
          </div>
          <div className="mt-5 space-y-2 text-sm">
            {[...rest, ['Leads this month', a.leadsThisMonth]].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3">
                <dt className="text-text-2">{k}</dt>
                <dd className="font-semibold text-text-strong">{v ?? 0}</dd>
              </div>
            ))}
          </div>
        </dl>
        <span className="mt-auto flex items-center gap-2 pt-6 text-sm font-semibold text-blue-ink">
          Open {a.name}
          <Icon name="go" className="go size-4" />
        </span>
      </Link>
    </li>
  )
}

export default function AdminAgents() {
  useTitle('Agents')
  const agents = useQuery({ queryKey: ['admin', 'agents'], queryFn: () => api('/admin/agents') })
  return (
    <section aria-labelledby="agents-title" className="glass-stage space-y-6">
      <PageHeader
        id="agents-title"
        title="Agents"
        description="Every agent at a glance: businesses on a plan with it, who used it this week, and this month's use and leads."
      />
      <QueryState query={agents} label="the agents">
        {(d) => (
          <ul className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {d.agents.map((a) => (
              <AgentCard key={a.key} a={a} />
            ))}
          </ul>
        )}
      </QueryState>
    </section>
  )
}
