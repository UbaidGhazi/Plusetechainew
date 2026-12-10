import { Link } from 'react-router'
import { UsageMeter } from '../../components/ui/index.js'
import { useOverview } from '../../features/app/api.js'
import { Card, QueryState, StateChip } from '../../features/app/parts.jsx'
import { formatDate } from '../../features/leads/labels.js'
import { CHANNEL_KIND_LABELS } from '../../features/admin/labels.js'
import { PageHeader } from '../../layouts/PageHeader.jsx'
import { useAuth } from '../../lib/auth.jsx'
import { useTitle } from '../../lib/useTitle.js'
import { cx } from '../../lib/cx.js'

// /app (business dashboard home): lead tiles, usage meters against the cap, and the state of each
// channel and agent per business. Every number comes from the server for this person's businesses.

const TILES = [
  { key: 'new', label: 'New', to: '?status=new', tint: 'price-blue' },
  { key: 'followUpDue', label: 'Follow-up due', to: '?status=follow_up_due', tint: 'price-lilac' },
  { key: 'overdue', label: 'Overdue', to: '?tab=overdue', tint: 'price-peach' },
  { key: 'booked', label: 'Booked', to: '?status=booked', tint: 'price-cyan' },
]

export default function Overview() {
  useTitle('Overview')
  const { me } = useAuth()
  const overview = useOverview()
  const leadsOpen = me?.screens?.includes('leads')

  return (
    <section aria-labelledby="overview-title" className="space-y-6">
      <PageHeader id="overview-title" title="Overview" eyebrow={me?.tenant?.name ?? 'Dashboard'} description="Today’s leads, what you have used this cycle, and the state of each agent." />
      <QueryState query={overview} label="the overview">
        {(data) => (
          <>
            <ul aria-label="Leads" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {TILES.map((t) => {
                const body = (
                  <>
                    <span className="block text-sm font-medium text-text-2">{t.label}</span>{' '}
                    <span className="mt-1 block font-display text-3xl font-semibold text-text-strong">
                      {data.counts[t.key]}
                      <span className="sr-only"> leads</span>
                    </span>
                    {t.key === 'overdue' && data.counts.overdue > 0 && <span className="mt-1 block text-xs font-medium text-danger">Overdue</span>}
                  </>
                )
                return (
                  <li key={t.key} className={cx('dash-tile rounded-[14px]', t.tint)}>
                    {leadsOpen ? (
                      <Link to={`/app/leads${t.to}`} className="block min-h-11 rounded-[14px] p-4 focus-visible:outline-2 focus-visible:outline-blue">
                        {body}
                      </Link>
                    ) : (
                      <div className="p-4">{body}</div>
                    )}
                  </li>
                )
              })}
            </ul>

            <div className="grid gap-4 lg:grid-cols-2">
              {data.businesses.map((b) => (
                <Card key={b.businessId} title={b.businessName}>
                  <p className="text-sm text-text-2">
                    {b.planName ?? 'No plan'} · cycle {formatDate(b.cycleStart)} – {formatDate(b.cycleEnd)}
                  </p>
                  <div className="mt-3 space-y-3">
                    {b.voiceMinutesLimit != null && <UsageMeter label="Voice minutes" used={b.voiceMinutesUsed} limit={b.voiceMinutesLimit} unit="min" />}
                    {b.chatSessionsLimit != null && <UsageMeter label="Chat sessions" used={b.chatSessionsUsed} limit={b.chatSessionsLimit} />}
                  </div>
                  <h3 className="mt-4 text-sm font-semibold text-text-strong">Channels</h3>
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {b.channels.map((c) => (
                      <li key={c.kind}>
                        <StateChip label={CHANNEL_KIND_LABELS[c.kind]} state={c.state} />
                      </li>
                    ))}
                    {!b.channels.length && <li className="text-sm text-text-2">No channels set up yet.</li>}
                  </ul>
                </Card>
              ))}
            </div>
          </>
        )}
      </QueryState>
    </section>
  )
}
