import { Icon } from '../../components/ui/Icon.jsx'
import { cx } from '../../lib/cx.js'

// The figures on the agent, billing and system pages: a glass card with a coloured icon. Inside a <dl>.

/** A rounded square with a white line icon. tone: blue, green, amber, sky, violet, pink or red. */
export function IconTile({ icon, tone = 'blue', className }) {
  return (
    <span aria-hidden="true" className={cx(`icon-tile icon-tile-${tone} grid size-10 shrink-0 place-items-center rounded-[12px]`, className)}>
      <Icon name={icon} />
    </span>
  )
}

export function AgentStat({ label, value, note, icon, tone }) {
  return (
    <div className="dash-card p-4 sm:p-5">
      <dt className="flex items-center gap-3 text-sm font-medium text-text-2">
        <IconTile icon={icon} tone={tone} />
        {label}
      </dt>
      <dd className="mt-4 font-display text-3xl font-bold text-text-strong">{value}</dd>
      {note && <dd className="mt-1 text-xs text-text-2">{note}</dd>}
    </div>
  )
}
