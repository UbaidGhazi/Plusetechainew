import { useAgents } from '../../features/app/api.js'
import { Card, QueryState, StateChip } from '../../features/app/parts.jsx'
import { PageHeader } from '../../layouts/PageHeader.jsx'
import { useTitle } from '../../lib/useTitle.js'

// /app/agents: on, off or fallback state of each agent the plan includes, with a short setup guide.
// Coming soon agents are listed but can never be switched on.

export default function Agents() {
  useTitle('Agents')
  const agents = useAgents()
  return (
    <section aria-labelledby="agents-title" className="space-y-6">
      <PageHeader id="agents-title" title="Agents" eyebrow="Dashboard" tint="price-lilac" description="What each agent in your plan is doing now. Fallback means calls or chats go to your fallback instead of the AI." />
      <QueryState query={agents} label="agents">
        {(data) => (
          <>
            {data.items.map((b) => (
              <Card key={b.businessId} title={b.businessName}>
                <p className="text-sm text-text-2">{b.planName ?? 'No plan'}</p>
                <ul className="mt-3 grid gap-3 md:grid-cols-2">
                  {b.agents.map((a) => (
                    <li key={a.key} className="rounded-[12px] border border-line-2 bg-page p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-text-strong">{a.label}</h3>
                        <StateChip state={a.state} />
                      </div>
                      <details className="mt-2">
                        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-blue-ink">Setup guide</summary>
                        <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm text-text-2">
                          {a.guide.map((step) => (
                            <li key={step}>{step}</li>
                          ))}
                        </ol>
                      </details>
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
            <Card title="Coming soon">
              <p className="text-sm text-text-2">These agents arrive in January. They cannot be switched on yet.</p>
              <ul className="mt-3 flex flex-wrap gap-2">
                {data.comingSoon.map((p) => (
                  <li key={p.code} className="rounded-pill bg-soft-2 px-2.5 py-1 text-xs font-medium text-text-2">
                    {p.name} · Coming soon
                  </li>
                ))}
              </ul>
            </Card>
          </>
        )}
      </QueryState>
    </section>
  )
}
