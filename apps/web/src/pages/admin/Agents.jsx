import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { QueryState } from '../../features/app/parts.jsx'
import { api } from '../../lib/apiClient.js'
import { cx } from '../../lib/cx.js'
import { PageHeader } from '../../layouts/PageHeader.jsx'
import { useTitle } from '../../lib/useTitle.js'

// /admin/agents (docs/leads-revenue-agents-plan.md, part 3): the three agents side by side: who has
// them on their plan, who used them in the last 7 days, this month's use and leads. Each card opens
// the agent's own page. Admins only; the API checks.

const TINT = { website: 'price-blue', whatsapp: 'price-mint', voice: 'price-lilac' }

function usageLines(a) {
  if (a.key === 'website') return [['Chats this month', a.chatsThisMonth]]
  if (a.key === 'whatsapp') return [['Conversations this month', a.conversationsThisMonth]]
  return [
    ['Calls this month', a.callsThisMonth],
    ['Call minutes this month', a.minutesThisMonth],
    ['AI cost (est.)', `US$${Number(a.estimatedCostUsd ?? 0).toFixed(2)}`],
  ]
}

export default function AdminAgents() {
  useTitle('Agents')
  const agents = useQuery({ queryKey: ['admin', 'agents'], queryFn: () => api('/admin/agents') })
  return (
    <section aria-labelledby="agents-title" className="space-y-6">
      <PageHeader
        id="agents-title"
        title="Agents"
        eyebrow="Admin panel"
        tint="price-lilac"
        description="Every agent at a glance: businesses on a plan with it, who used it this week, and this month's use and leads."
      />
      <QueryState query={agents} label="the agents">
        {(d) => (
          <ul className="grid gap-4 lg:grid-cols-3">
            {d.agents.map((a) => (
              <li key={a.key} className={cx('dash-tile rounded-[16px]', TINT[a.key])}>
                <Link to={a.detail} className="block h-full rounded-[16px] p-5 focus-visible:outline-2 focus-visible:outline-blue">
                  <h2 className="font-display text-lg font-semibold text-text-strong">{a.name}</h2>
                  <dl className="mt-4 grid grid-cols-2 gap-3">
                    <div>
                      <dt className="text-xs text-text-2">Businesses on a plan</dt>
                      <dd className="font-display text-2xl font-semibold text-text-strong">{a.businesses}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-text-2">Active in the last 7 days</dt>
                      <dd className="font-display text-2xl font-semibold text-text-strong">{a.activeLast7Days}</dd>
                    </div>
                  </dl>
                  <dl className="mt-4 space-y-1 border-t border-line-2 pt-3 text-sm">
                    {[...usageLines(a), ['Leads this month', a.leadsThisMonth]].map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-3">
                        <dt className="text-text-2">{k}</dt>
                        <dd className="font-mono text-text-strong">{v ?? 0}</dd>
                      </div>
                    ))}
                  </dl>
                  <span className="mt-4 block text-sm font-medium text-blue-ink">Open {a.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </section>
  )
}
