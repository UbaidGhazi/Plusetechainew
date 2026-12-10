import { AGENT_LABELS, formatCad } from '@pulse/shared'
import { Field, useToast } from '../../components/ui/index.js'
import { useCreatePlanVersion, usePlans } from '../../features/admin/api.js'
import { Card, FormDialog, QueryState } from '../../features/app/parts.jsx'
import { formatDate } from '../../features/leads/labels.js'
import { PageHeader } from '../../layouts/PageHeader.jsx'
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
const allowanceText = (a) =>
  Object.entries(a ?? {})
    .map(([k, v]) => `${v.toLocaleString()} ${allowanceLabel(k).toLowerCase()}`)
    .join(', ') || 'None'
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
    <section aria-labelledby="plans-title" className="space-y-6">
      <PageHeader
        id="plans-title"
        title="Plans and pricing"
        eyebrow="Admin panel"
        tint="price-lilac"
        description="Prices in CAD, before tax. A change is a new version; nobody's price changes without a plan change."
      />
      <QueryState query={plans} label="plans">
        {(data) => (
          <ul className="grid gap-4 lg:grid-cols-2">
            {data.items.map((p) => (
              <li key={p.code}>
                <Card
                  title={p.name}
                  actions={p.comingSoon ? <span className="rounded-pill bg-soft-2 px-2.5 py-1 text-xs font-medium text-text-2">Coming soon</span> : <NewVersion plan={p} />}
                >
                  <p className="text-sm text-text-2">Agents: {p.agents.map((a) => AGENT_LABELS[a] ?? a).join(', ') || 'None yet'}</p>
                  <ol className="mt-3 space-y-3" aria-label={`${p.name} versions, newest first`}>
                    {p.versions.map((v, i) => (
                      <li key={v.version} className="rounded-control border border-line-1 p-3 text-sm">
                        <p className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="font-mono font-medium text-text-strong">{v.version}</span>
                          <span className="text-xs text-text-2">
                            {i === 0 ? 'Newest · ' : ''}
                            {v.businesses} {v.businesses === 1 ? 'business' : 'businesses'} · added {formatDate(v.createdAt.slice(0, 10))}
                          </span>
                        </p>
                        <p className="mt-1 text-text">
                          {formatCad(v.monthlyCents)}/month, {formatCad(v.setupCents)} setup
                        </p>
                        <p className="text-text-2">{v.limitsText}</p>
                        <p className="text-xs text-text-2">Allowances: {allowanceText(v.allowances)}</p>
                      </li>
                    ))}
                  </ol>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </section>
  )
}
