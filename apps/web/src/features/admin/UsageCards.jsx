import { Link } from 'react-router'
import { UsageMeter } from '../../components/ui/index.js'
import { cx } from '../../lib/cx.js'
import { formatDate } from '../leads/labels.js'
import { IconTile } from './AgentStat.jsx'
import { CHANNEL_KIND_LABELS, CHANNEL_STATE_LABELS, STATE_CLASSES } from './labels.js'

/** Allowance that is not part of the package: say so instead of drawing an empty meter. */
function NotIncluded({ label, used, unit }) {
  return (
    <div className="meter-box rounded-[12px] border border-line-2 bg-soft p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-medium text-text">{label}</span>
        <span className="font-mono text-sm text-text-2">
          {used.toLocaleString()} {unit}
        </span>
      </div>
      <p className="mt-3 text-sm text-text-2">Not included in this package.</p>
    </div>
  )
}

function Meter({ label, used, limit, unit }) {
  return limit == null ? <NotIncluded label={label} used={used} unit={unit} /> : <UsageMeter label={label} used={used} limit={limit} unit={unit} />
}

export function ChannelStates({ channels }) {
  if (!channels.length) return <p className="text-sm text-text-2">No channels set up.</p>
  return (
    <ul aria-label="Channels" className="flex flex-wrap gap-2">
      {channels.map((c) => (
        <li key={`${c.businessName ?? ''}-${c.kind}`} className={cx('rounded-pill px-2.5 py-1 text-xs font-medium', STATE_CLASSES[c.state])}>
          {c.businessName ? `${c.businessName} · ` : ''}
          {CHANNEL_KIND_LABELS[c.kind]}: {CHANNEL_STATE_LABELS[c.state]}
        </li>
      ))}
    </ul>
  )
}

/** One card per business: cycle dates, voice and chat meters, channel states. */
/** capHref(row): optional link to where an admin changes that business's caps. */
export function UsageCards({ rows, capHref }) {
  return (
    <ul className="grid gap-4 lg:grid-cols-2">
      {rows.map((r) => (
        <li key={r.businessId} className="dash-card a-fade space-y-3 rounded-[16px] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-3 font-display text-lg font-bold text-text-strong">
              <IconTile icon="businesses" tone="sky" />
              {r.businessName}
            </h2>
            <p className="text-sm text-text-2">
              {formatDate(r.cycleStart)} – {formatDate(r.cycleEnd)}
            </p>
          </div>
          <Meter label={`Voice minutes, ${r.businessName}`} used={r.voiceMinutesUsed} limit={r.voiceMinutesLimit} unit="min" />
          <Meter label={`Chat sessions, ${r.businessName}`} used={r.chatSessionsUsed} limit={r.chatSessionsLimit} unit="chats" />
          {r.waConversationsUsed != null &&
            (r.waConversationsLimit != null ? (
              <UsageMeter label={`WhatsApp conversations, ${r.businessName}`} used={r.waConversationsUsed} limit={r.waConversationsLimit} unit="chats" />
            ) : (
              <p className="text-sm text-text-2">
                WhatsApp conversations, {r.businessName}: {r.waConversationsUsed.toLocaleString()} (no monthly cap)
              </p>
            ))}
          <ChannelStates channels={r.channels} />
          {capHref && (
            <Link to={capHref(r)} className="inline-flex min-h-11 items-center text-sm font-medium text-blue-ink underline-offset-4 hover:underline">
              Change caps for {r.businessName}
            </Link>
          )}
        </li>
      ))}
    </ul>
  )
}
