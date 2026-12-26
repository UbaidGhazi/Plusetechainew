import { useSearchParams } from 'react-router'
import { CHANGE_REQUEST_KIND_LABELS, CHANGE_REQUEST_STATUS_LABELS, PLANS, PLAN_REQUEST_STATUS_LABELS } from '@pulse/shared'
import { EmptyState, Field, Segmented, useToast } from '../../components/ui/index.js'
import { IconTile } from '../../features/admin/AgentStat.jsx'
import { useChangeRequests, useDecidePlanRequest, useDecideRequest, usePlanRequests } from '../../features/admin/api.js'
import { TIME_ZONES, planName, zoneLabel } from '../../features/admin/labels.js'
import { Card, FormDialog, QueryState } from '../../features/app/parts.jsx'
import { formatDateTime } from '../../features/leads/labels.js'
import { PageHeader } from '../../layouts/PageHeader.jsx'
import { cx } from '../../lib/cx.js'
import { useTitle } from '../../lib/useTitle.js'

// /admin/approvals: requests subscribers send to Deskavo (new locations, routing, FAQs, plan
// changes, cancellations, activation of a new account). Approving applies the change; rejecting
// changes nothing. Plan requests from /signup come first: approving one creates the account.

const VIEWS = [
  { key: 'pending', label: 'Waiting' },
  { key: 'decided', label: 'Decided' },
]

const STATUS_CLASSES = {
  pending: 'bg-due-bg text-due-ink',
  approved: 'bg-mint text-booked-ink',
  rejected: 'bg-danger-bg text-danger',
  withdrawn: 'bg-soft-2 text-text-2',
}

const KIND_LOOK = {
  new_business: { icon: 'businesses', tone: 'green' },
  routing: { icon: 'settings', tone: 'sky' },
  faqs: { icon: 'agent', tone: 'blue' },
  plan_change: { icon: 'plans', tone: 'pink' },
  cancellation: { icon: 'bell', tone: 'red' },
  activation: { icon: 'approvals', tone: 'violet' },
}

const APPROVE_EFFECT = {
  routing: 'The callback inbox and fallback destination change now.',
  faqs: 'These answers become the live FAQs, with you as the approver. The previous version is kept.',
  plan_change: 'The business moves to the newest version of this plan. Its screens change on the next page load.',
  new_business: 'The business is created on this plan, starting today. Its channels start switched off, apart from the web form.',
  cancellation: 'Every channel of this business is switched off. Its leads and history are kept.',
  activation: 'The account goes live today: its FAQs are published with you as the approver and its channels switch on.',
}
const LIVE_PLANS = PLANS.filter((p) => !p.comingSoon)

/** What the subscriber asked for, in a few lines. */
function Details({ r }) {
  const d = r.details ?? {}
  const rows = {
    routing: [['Callback inbox', d.callbackInbox], ['Fallback destination', d.fallbackDestination]],
    plan_change: [['New plan', planName(d.planCode)]],
    new_business: [['Name', d.name], ['Plan', planName(d.planCode)], ['Time zone', d.timeZone && zoneLabel(d.timeZone)]],
    faqs: [['Questions', d.items?.length]],
    cancellation: [],
    activation: [
      ['Businesses', d.businesses?.length],
      ['FAQs', d.businesses?.reduce((n, b) => n + (b.faqs?.length ?? 0), 0)],
    ],
  }[r.kind] ?? []
  return (
    <div className="space-y-2 text-sm">
      {rows.length > 0 && (
        <dl className="grid gap-2 sm:grid-cols-2">
          {rows.map(([k, v]) => (
            <div key={k} className="glass-inset px-3.5 py-2.5">
              <dt className="text-text-2">{k}</dt>
              <dd className="font-medium break-words text-text-strong">{v ?? '—'}</dd>
            </div>
          ))}
        </dl>
      )}
      {r.kind === 'faqs' && (
        <details className="glass-inset p-3">
          <summary className="min-h-11 cursor-pointer content-center font-medium text-blue-ink">Read the {d.items.length} questions and answers</summary>
          <dl className="mt-2 space-y-2">
            {d.items.map((f, i) => (
              <div key={i}>
                <dt className="font-medium text-text">{f.question}</dt>
                <dd className="text-text-2">{f.answer}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      {d.note && <p className="text-text-2">Note from the subscriber: {d.note}</p>}
    </div>
  )
}

function Decide({ r, decision }) {
  const decide = useDecideRequest()
  const toast = useToast()
  const approve = decision === 'approve'
  return (
    <FormDialog
      trigger={approve ? 'Approve' : 'Reject'}
      triggerVariant={approve ? 'primary' : 'secondary'}
      title={`${approve ? 'Approve' : 'Reject'}: ${CHANGE_REQUEST_KIND_LABELS[r.kind].toLowerCase()}`}
      description={approve ? APPROVE_EFFECT[r.kind] : 'Nothing changes. The subscriber sees the request as rejected.'}
      submitLabel={approve ? 'Approve and apply' : 'Reject request'}
      onSubmit={async (form) => {
        await decide.mutateAsync({ id: r.id, decision, note: form.get('note') || undefined })
        toast({ title: approve ? 'Request approved' : 'Request rejected', variant: 'success' })
      }}
    >
      <Field id={`note-${decision}-${r.id}`} name="note" label="Note (optional, kept with the request)" as="textarea" maxLength={500} />
    </FormDialog>
  )
}

/** Approve: create the account for this request. The visitor's answers are the starting values. */
function ApprovePlanRequest({ r }) {
  const decide = useDecidePlanRequest()
  const toast = useToast()
  const p = `pr-${r.id}`
  return (
    <FormDialog
      trigger="Approve"
      triggerVariant="primary"
      title={`Approve plan request ${r.ref}`}
      description="This creates the business and its owner account on the plan, with channels switched off. The owner gets an invite email, completes the setup and sends it to you for activation."
      submitLabel="Create the account"
      onSubmit={async (form) => {
        const body = Object.fromEntries(['planCode', 'businessName', 'timeZone', 'ownerName', 'ownerEmail', 'billingDay', 'note'].map((k) => [k, form.get(k)]))
        const { invite } = await decide.mutateAsync({ id: r.id, decision: 'approve', ...body, note: body.note || undefined })
        toast(
          invite === 'not_sent'
            ? { title: 'Account created, but the invite email was not sent', description: `Open Users and send the invite to ${body.ownerEmail} again.`, variant: 'error' }
            : { title: 'Account created', description: `The link to join was emailed to ${body.ownerEmail}.`, variant: 'success' },
        )
      }}
    >
      {(errors) => (
        <>
          <Field id={`${p}-plan`} name="planCode" label="Plan" as="select" defaultValue={r.planCode} error={errors.planCode}>
            {LIVE_PLANS.map((plan) => (
              <option key={plan.code} value={plan.code}>
                {plan.name}
              </option>
            ))}
          </Field>
          <Field id={`${p}-business`} name="businessName" label="Business name" required defaultValue={r.businessName} maxLength={120} error={errors.businessName} />
          <Field id={`${p}-tz`} name="timeZone" label="Time zone" as="select" defaultValue={r.timeZone} error={errors.timeZone}>
            {TIME_ZONES.map((tz) => (
              <option key={tz} value={tz}>
                {zoneLabel(tz)}
              </option>
            ))}
          </Field>
          <Field id={`${p}-owner`} name="ownerName" label="Owner name" required defaultValue={r.name} maxLength={120} error={errors.ownerName} />
          <Field id={`${p}-email`} name="ownerEmail" label="Owner email" type="email" required defaultValue={r.email} help="The link to join goes to this address only. It becomes the owner’s sign-in." error={errors.ownerEmail} />
          <Field id={`${p}-day`} name="billingDay" label="Billing day" type="number" min={1} max={28} required defaultValue={Math.min(new Date().getDate(), 28)} help="Day 1 to 28 of each month." error={errors.billingDay} />
          <Field id={`${p}-note`} name="note" label="Note (optional, kept with the request)" as="textarea" maxLength={500} error={errors.note} />
        </>
      )}
    </FormDialog>
  )
}

function RejectPlanRequest({ r }) {
  const decide = useDecidePlanRequest()
  const toast = useToast()
  return (
    <FormDialog
      trigger="Reject"
      title={`Reject plan request ${r.ref}`}
      description={r.paidAt ? 'They already paid by card. Rejecting stops further charges; refund the first payment in Stripe and tell them why.' : 'No account is created. Contact the visitor yourself if they should hear why.'}
      submitLabel="Reject request"
      onSubmit={async (form) => {
        await decide.mutateAsync({ id: r.id, decision: 'reject', note: form.get('note') || undefined })
        toast({ title: 'Plan request rejected', variant: 'success' })
      }}
    >
      <Field id={`pr-note-reject-${r.id}`} name="note" label="Note (optional, kept with the request)" as="textarea" maxLength={500} />
    </FormDialog>
  )
}

/** Plan requests from /signup. Shown only when this view has some. */
function PlanRequests({ view }) {
  const requests = usePlanRequests(view)
  const items = requests.data?.items ?? []
  if (!items.length) return null
  return (
    <section aria-labelledby="plan-requests-title" className="space-y-4">
      <h2 id="plan-requests-title" className="text-lg font-semibold text-text-strong">
        Plan requests from the website
      </h2>
      <ul className="space-y-4">
        {items.map((r) => (
          <li key={r.id}>
            <Card
              icon={<IconTile icon="plans" tone="pink" />}
              title={`${planName(r.planCode)} for ${r.businessName}`}
              actions={<span className={cx('rounded-pill px-2.5 py-1 text-xs font-medium', STATUS_CLASSES[r.status])}>{PLAN_REQUEST_STATUS_LABELS[r.status]}</span>}
            >
              <p className="mb-3 text-sm text-text-2">
                {r.ref} · sent {formatDateTime(r.createdAt)}
                {r.paidAt && <span className="font-medium text-booked-ink"> · Paid by card {formatDateTime(r.paidAt)}</span>}
              </p>
              <dl className="grid gap-2 text-sm sm:grid-cols-2">
                {[
                  ['Contact', r.name],
                  ['Email', r.email],
                  ['Phone', r.phone],
                  ['Time zone', zoneLabel(r.timeZone)],
                ].map(([k, v]) => (
                  <div key={k} className="glass-inset px-3.5 py-2.5">
                    <dt className="text-text-2">{k}</dt>
                    <dd className="font-medium break-words text-text-strong">{v || '—'}</dd>
                  </div>
                ))}
              </dl>
              {r.note && <p className="mt-2 text-sm text-text-2">Note from the visitor: {r.note}</p>}
              {r.status === 'pending' ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  <ApprovePlanRequest r={r} />
                  <RejectPlanRequest r={r} />
                </div>
              ) : (
                <p className="mt-4 text-sm text-text-2">
                  {PLAN_REQUEST_STATUS_LABELS[r.status]}
                  {r.decidedBy ? ` by ${r.decidedBy}` : ''}
                  {r.decidedAt ? ` on ${formatDateTime(r.decidedAt)}` : ''}
                  {r.decisionNote ? `: ${r.decisionNote}` : ''}
                </p>
              )}
            </Card>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default function Approvals() {
  useTitle('Approvals')
  const [params, setParams] = useSearchParams()
  const view = VIEWS.find((v) => v.key === params.get('view')) ?? VIEWS[0]
  const requests = useChangeRequests(view.key)

  return (
    <section aria-labelledby="approvals-title" className="glass-stage space-y-6">
      <PageHeader id="approvals-title" title="Approvals" description="Plan requests from the website and requests from subscribers. Nothing changes until you approve it." />
      <Segmented label="Show" value={view.key} onChange={(v) => setParams(v === 'pending' ? {} : { view: v }, { replace: true })} options={VIEWS.map((v) => [v.key, v.label])} />
      <PlanRequests view={view.key} />
      <QueryState query={requests} label="requests">
        {(data) =>
          data.items.length ? (
            <ul className="space-y-4">
              {data.items.map((r) => (
                <li key={r.id}>
                  <Card
                    icon={<IconTile {...KIND_LOOK[r.kind]} />}
                    title={CHANGE_REQUEST_KIND_LABELS[r.kind]}
                    actions={<span className={cx('rounded-pill px-2.5 py-1 text-xs font-medium', STATUS_CLASSES[r.status])}>{CHANGE_REQUEST_STATUS_LABELS[r.status]}</span>}
                  >
                    <p className="mb-3 text-sm text-text-2">
                      {r.tenantName}
                      {r.businessName ? ` · ${r.businessName}` : ''} · sent {formatDateTime(r.createdAt)}
                      {r.requestedBy ? ` by ${r.requestedBy}` : ''}
                    </p>
                    <Details r={r} />
                    {r.status === 'pending' ? (
                      <div className="mt-4 flex flex-wrap gap-2">
                        <Decide r={r} decision="approve" />
                        <Decide r={r} decision="reject" />
                      </div>
                    ) : (
                      <p className="mt-4 text-sm text-text-2">
                        {CHANGE_REQUEST_STATUS_LABELS[r.status]}
                        {r.decidedBy ? ` by ${r.decidedBy}` : ''}
                        {r.decidedAt ? ` on ${formatDateTime(r.decidedAt)}` : ''}
                        {r.decisionNote ? `: ${r.decisionNote}` : ''}
                      </p>
                    )}
                  </Card>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title={view.key === 'pending' ? 'Nothing waiting' : 'No decided requests yet'} message={view.key === 'pending' ? 'New requests from subscribers appear here.' : undefined} />
          )
        }
      </QueryState>
    </section>
  )
}
