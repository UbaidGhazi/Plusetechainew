import { INVOICE_STATUS_LABELS, formatCad } from '@pulse/shared'
import { useSearchParams } from 'react-router'
import { Button, Field, useToast } from '../../components/ui/index.js'
import { IconTile } from '../../features/admin/AgentStat.jsx'
import { useBilling, useCardPage, useChangeRequest } from '../../features/app/api.js'
import { Card, FormDialog, QueryState, RequestList } from '../../features/app/parts.jsx'
import { formatDate } from '../../features/leads/labels.js'
import { ApiError } from '../../lib/apiClient.js'
import { PageHeader } from '../../layouts/PageHeader.jsx'
import { useTitle } from '../../lib/useTitle.js'

// /app/billing (owners): the current plan and version, setup fee and invoice status. Upgrades and
// cancellations are requests to Deskavo: no automatic upgrades, no overage charges. Cards are paid on Stripe's own page.

function ChangePlan({ item, plans }) {
  const request = useChangeRequest()
  const toast = useToast()
  const others = plans.filter((p) => p.code !== item.planCode)
  return (
    <FormDialog
      trigger="Request a plan change"
      title={`Change plan for ${item.businessName}`}
      description="Deskavo confirms the change with you and sends a new invoice. Nothing changes until then."
      submitLabel="Send request"
      onSubmit={async (form) => {
        await request.mutateAsync({ kind: 'plan_change', businessId: item.businessId, details: { planCode: form.get('planCode'), note: form.get('note') || undefined } })
        toast({ title: 'Plan change request sent', variant: 'success' })
      }}
    >
      {(errors) => (
        <>
          <Field id={`pc-${item.businessId}`} name="planCode" label="New plan" as="select" defaultValue={others[0]?.code} error={errors.planCode}>
            {others.map((p) => (
              <option key={p.code} value={p.code}>
                {`${p.name}: ${formatCad(p.monthlyCents)}/month`}
              </option>
            ))}
          </Field>
          <Field id={`pc-note-${item.businessId}`} name="note" label="Note (optional)" as="textarea" />
        </>
      )}
    </FormDialog>
  )
}

function Cancel({ item }) {
  const request = useChangeRequest()
  const toast = useToast()
  return (
    <FormDialog
      trigger="Request cancellation"
      title={`Cancel ${item.businessName}?`}
      description="Deskavo confirms the end date with you. Your lead history is kept and you can export it at any time."
      submitLabel="Send cancellation request"
      onSubmit={async (form) => {
        await request.mutateAsync({ kind: 'cancellation', businessId: item.businessId, details: { note: form.get('note') || undefined } })
        toast({ title: 'Cancellation request sent', variant: 'success' })
      }}
    >
      <Field id={`cn-note-${item.businessId}`} name="note" label="Reason (optional)" as="textarea" />
    </FormDialog>
  )
}

/** Paying by card, when Deskavo has it switched on. */
function CardPayment({ account, paid }) {
  const page = useCardPage()
  const toast = useToast()
  if (!account.paysByCard && !account.cardAvailable) return null
  const open = (name) =>
    page.mutate(name, { onError: (err) => toast({ title: err instanceof ApiError && err.status < 600 ? err.message : 'Card payments are not available right now. Try again.', variant: 'error' }) })
  const setup = account.setupFeeReceived ? 0 : account.setupCents
  return (
    <div className="mt-4 border-t border-line-1 pt-4 text-sm">
      {account.paysByCard ? (
        <>
          <p className="text-text">You pay by card: {formatCad(account.monthlyCents)} a month, before tax.</p>
          <Button className="mt-3" variant="secondary" loading={page.isPending} onClick={() => open('portal')}>
            Card and invoices
          </Button>
        </>
      ) : paid ? (
        <p role="status" className="text-text">Thank you. We are confirming your payment; this takes a moment.</p>
      ) : (
        <>
          <p className="text-text">
            Pay by card: {formatCad(account.monthlyCents)} a month{setup ? ` and ${formatCad(setup)} setup, once` : ''}, before tax. You pay on Stripe’s secure page; Deskavo never sees your card number.
          </p>
          {account.cardTest && <p className="mt-2 text-due-ink">Test mode: no real money is taken. Use card 4242 4242 4242 4242.</p>}
          <Button className="mt-3" loading={page.isPending} onClick={() => open('checkout')}>
            Pay by card
          </Button>
        </>
      )}
    </div>
  )
}

export default function Billing() {
  useTitle('Plan and billing')
  const paid = useSearchParams()[0].get('card') === 'done'
  const billing = useBilling(paid)
  return (
    <section aria-labelledby="billing-title" className="glass-stage space-y-6">
      <PageHeader id="billing-title" title="Plan and billing" description="Prices in CAD, before tax. There are no automatic upgrades or overage charges." />
      <QueryState query={billing} label="plan and billing">
        {(data) => (
          <>
            <Card icon={<IconTile icon="billing" tone="pink" />} title={data.account.name}>
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div className="glass-inset px-3.5 py-3">
                  <dt className="font-medium text-text">Setup fee</dt>
                  <dd className="text-text-2">{data.account.setupFeeReceived ? 'Received' : 'Not received yet'}</dd>
                </div>
                <div className="glass-inset px-3.5 py-3">
                  <dt className="font-medium text-text">Latest invoice</dt>
                  <dd className="text-text-2">{INVOICE_STATUS_LABELS[data.account.invoiceStatus]}</dd>
                </div>
              </dl>
              <CardPayment account={data.account} paid={paid} />
            </Card>
            <div className="grid gap-4 lg:grid-cols-2">
              {data.items.map((item) => (
                <Card key={item.businessId} icon={<IconTile icon="businesses" tone="green" />} title={item.businessName}>
                  <dl className="grid gap-3 text-sm sm:grid-cols-2">
                    <div className="glass-inset px-3.5 py-3">
                      <dt className="font-medium text-text">Plan</dt>
                      <dd className="text-text-2">
                        {item.planName} <span className="text-xs">(version {item.planVersion})</span>
                      </dd>
                    </div>
                    <div className="glass-inset px-3.5 py-3">
                      <dt className="font-medium text-text">Price</dt>
                      <dd className="text-text-2">
                        {formatCad(item.monthlyCents)}/month, {formatCad(item.setupCents)} setup
                      </dd>
                    </div>
                    <div className="glass-inset px-3.5 py-3">
                      <dt className="font-medium text-text">Active since</dt>
                      <dd className="text-text-2">{formatDate(item.activationDate)}</dd>
                    </div>
                    <div className="glass-inset px-3.5 py-3">
                      <dt className="font-medium text-text">This cycle</dt>
                      <dd className="text-text-2">
                        {formatDate(item.cycleStart)} – {formatDate(item.cycleEnd)}
                      </dd>
                    </div>
                  </dl>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <ChangePlan item={item} plans={data.plans} />
                    <Cancel item={item} />
                  </div>
                </Card>
              ))}
            </div>
            <Card icon={<IconTile icon="approvals" tone="sky" />} title="Plan requests">
              <RequestList requests={data.requests} empty="No plan or cancellation requests." describe={(r) => (r.details?.planCode ? data.plans.find((p) => p.code === r.details.planCode)?.name : null)} />
            </Card>
          </>
        )}
      </QueryState>
    </section>
  )
}
