import { AGENT_LABELS, formatCad } from '@pulse/shared'
import { Field, useToast } from '../../components/ui/index.js'
import { AgentStat, IconTile } from '../../features/admin/AgentStat.jsx'
import { useCreatePlanVersion, usePlans } from '../../features/admin/api.js'
import { Card, FormDialog, QueryState } from '../../features/app/parts.jsx'
import { formatDate } from '../../features/leads/labels.js'
import { PageHeader } from '../../layouts/PageHeader.jsx'
import { cx } from '../../lib/cx.js'
import { useTitle } from '../../lib/useTitle.js'

// /admin/plans: the versioned plans. A price or allowance change is a new version: businesses stay
// on the version they have, and new businesses and plan changes get the newest one. The public
// pricing page reads packages/shared/plans.js, so it changes only when that file does.

const ALLOWANCE_LABELS = {
  voiceMinutes: 'Voice minutes',
  chatSessions: 'Chat sessions',
  faqs: 'FAQs',
  numbers: 'Phone numbers',
  sites: 'Websites',
  replyDrafts: 'Reply drafts',
  textDrafts: 'Text drafts',
  videoScripts: 'Video scripts',
  savedReplyUpdates: 'Saved reply updates',
  greetingRefreshes: 'Greeting refreshes',
  locations: 'Locations',
  reviewDrafts: 'Review drafts',
  bookingRequests: 'Booking requests',
}
const allowanceLabel = (k) => ALLOWANCE_LABELS[k] ?? k.replace(/([A-Z])/g, ' $1').toLowerCase()
/** "1 website", "25 FAQs". */
const allowanceText = (k, v) => {
  const label = k === 'faqs' ? 'FAQs' : allowanceLabel(k).toLowerCase()
  return `${v.toLocaleString()} ${v === 1 ? label.replace(/(?<=sh)es$|s$/, '') : label}`
}
const allowances = (a) => Object.entries(a ?? {}).map(([k, v]) => allowanceText(k, v))
const LOOK = {
  website_lead_desk: { icon: 'agent', tone: 'blue' },
  whatsapp_lead_desk_care: { icon: 'whatsapp', tone: 'green' },
  ai_receptionist: { icon: 'voice', tone: 'amber' },
  phone_web_lead_desk: { icon: 'agents', tone: 'violet' },
}
const count = (n) => `${n} ${n === 1 ? 'business' : 'businesses'}`

/** One version of a plan: the newest is shown large, older ones small below it. */
function Version({ v, newest }) {
  const included = allowances(v.allowances)
  return (
    <li className={newest ? '' : 'glass-inset p-3.5 text-sm'}>
      <p className={newest ? 'flex items-baseline gap-1.5' : 'font-medium text-text'}>
        <span className={newest ? 'font-display text-4xl font-bold text-text-strong' : ''}>{formatCad(v.monthlyCents)}</span>
        <span className={newest ? 'text-sm text-text-2' : ''}>/month</span>
      </p>
      <p className="mt-1 text-sm text-text-2">
        {formatCad(v.setupCents)} setup. {v.limitsText}
      </p>
      {newest && included.length > 0 && (
        <ul aria-label="Allowances" className="mt-4 flex flex-wrap gap-2 text-[13px] font-medium text-text">
          {included.map((t) => (
            <li key={t} className="glass-inset px-3 py-1.5">
              {t}
            </li>
          ))}
        </ul>
      )}
      {!newest && included.length > 0 && <p className="mt-1 text-xs text-text-2">Allowances: {included.join(', ')}</p>}
      <p className={cx('text-xs text-text-2', newest ? 'mt-4' : 'mt-2')}>
        {newest ? 'Newest version' : 'Version'} {v.version}, {count(v.businesses)}, added {formatDate(v.createdAt.slice(0, 10))}
      </p>
    </li>
  )
}
const toCents = (v) => Math.round(Number.parseFloat(String(v).replace(/[$,\s]/g, '')) * 100)

function NewVersion({ plan }) {
  const create = useCreatePlanVersion()
  const toast = useToast()
  const latest = plan.versions[0]
  const keys = Object.keys(latest?.allowances ?? {})
  return (
    <FormDialog
      trigger="Add a version"
      title={`New version of ${plan.name}`}
      description="Businesses on the current version keep it. New businesses and plan changes get this one."
      submitLabel="Publish version"
      onSubmit={async (form) => {
        await create.mutateAsync({
          code: plan.code,
          monthlyCents: toCents(form.get('monthly')),
          setupCents: toCents(form.get('setup')),
          limitsText: form.get('limitsText'),
          allowances: Object.fromEntries(keys.map((k) => [k, Number.parseInt(form.get(`a-${k}`), 10)])),
        })
        toast({ title: `${plan.name}: new version published`, variant: 'success' })
      }}
    >
      {(errors) => (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={`pv-monthly-${plan.code}`} name="monthly" label="Monthly rate (CAD)" inputMode="decimal" defaultValue={latest ? (latest.monthlyCents / 100).toFixed(2) : ''} error={errors.monthlyCents} />
            <Field id={`pv-setup-${plan.code}`} name="setup" label="Setup fee (CAD)" inputMode="decimal" defaultValue={latest ? (latest.setupCents / 100).toFixed(2) : ''} error={errors.setupCents} />
          </div>
          <Field id={`pv-limits-${plan.code}`} name="limitsText" label="Limits, as shown to customers" defaultValue={latest?.limitsText ?? ''} maxLength={200} error={errors.limitsText} />
          {keys.length > 0 && (
            <fieldset className="grid gap-4 sm:grid-cols-2">
              <legend className="mb-2 text-sm font-semibold text-text-strong">Allowances per business per cycle</legend>
              {keys.map((k) => (
                <Field key={k} id={`pv-${plan.code}-${k}`} name={`a-${k}`} label={allowanceLabel(k)} type="number" min={0} defaultValue={latest.allowances[k]} error={errors[k]} />
              ))}
            </fieldset>
          )}
        </>
      )}
    </FormDialog>
  )
}

export default function Plans() {
  useTitle('Plans and pricing')
  const plans = usePlans()
  return (
    <section aria-labelledby="plans-title" className="glass-stage space-y-6">
      <PageHeader
        id="plans-title"
        title="Plans and pricing"
        description="Prices in CAD, before tax. A change is a new version; nobody's price changes without a plan change."
      />
      <QueryState query={plans} label="plans">
        {(data) => (
          <div className="space-y-6">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
              <AgentStat icon="plans" tone="pink" label="Plans on sale" value={data.items.filter((p) => !p.comingSoon).length} />
              <AgentStat icon="businesses" tone="green" label="Businesses on a plan" value={data.items.reduce((n, p) => n + p.versions.reduce((m, v) => m + v.businesses, 0), 0)} />
              <AgentStat icon="bell" tone="sky" label="Coming soon" value={data.items.filter((p) => p.comingSoon).length} />
            </dl>
            <ul className="grid items-start gap-5 lg:grid-cols-2">
              {/* Plans on sale first. */}
              {[...data.items].sort((a, b) => Boolean(a.comingSoon) - Boolean(b.comingSoon)).map((p) => (
                <li key={p.code}>
                  <Card
                    className="p-6"
                    icon={<IconTile {...(LOOK[p.code] ?? { icon: 'plans', tone: 'sky' })} />}
                    title={p.name}
                    actions={p.comingSoon ? <span className="rounded-pill bg-soft-2 px-2.5 py-1 text-xs font-medium text-text-2">Coming soon</span> : <NewVersion plan={p} />}
                  >
                    <p className="text-sm text-text-2">Agents: {p.agents.map((a) => AGENT_LABELS[a] ?? a).join(', ') || 'None yet'}</p>
                    <ol className="mt-3 space-y-3" aria-label={`${p.name} versions, newest first`}>
                      {p.versions.map((v, i) => (
                        <Version key={v.version} v={v} newest={i === 0} />
                      ))}
                    </ol>
                  </Card>
                </li>
              ))}
            </ul>
          </div>
        )}
      </QueryState>
    </section>
  )
}
