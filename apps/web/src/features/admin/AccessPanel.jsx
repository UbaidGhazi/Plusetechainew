import { useState } from 'react'
import { Button, ConfirmDialog, EmptyState, ErrorState, Field, Skeleton, useToast } from '../../components/ui/index.js'
import { errorMessage } from '../app/errors.js'
import { FormDialog, StateChip } from '../app/parts.jsx'
import { formatDate } from '../leads/labels.js'
import { useAccess, useCreateUser, useUpdateSubscription } from './api.js'

// Dashboard access tab (admin, step 4): for each business of the account, the plan it is on, the
// /app screens and agents that plan opens, and the owner account. An admin can move a business to
// another plan and close (or reopen) the screens the plan opens. The owner sees the change on the
// next page load; the API refuses closed screens straight away.

function PlanChange({ business, plans, tenantId }) {
  const update = useUpdateSubscription(tenantId)
  const toast = useToast()
  const [planCode, setPlanCode] = useState(business.planCode)
  const [asking, setAsking] = useState(false)
  const target = plans.find((p) => p.code === planCode)
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Field id={`plan-${business.businessId}`} label="Plan" as="select" value={planCode} onChange={(e) => setPlanCode(e.target.value)}>
        {plans.map((p) => (
          <option key={p.code} value={p.code}>
            {p.name}
          </option>
        ))}
      </Field>
      <Button variant="secondary" disabled={planCode === business.planCode} onClick={() => setAsking(true)}>
        Change plan
      </Button>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={`Move ${business.name} to ${target?.name ?? ''}?`}
        description="It moves to the newest version of the plan. The screens and agents change on the owner's next page load; new channels start switched off."
        confirmLabel="Change plan"
        onConfirm={async () => {
          try {
            await update.mutateAsync({ businessId: business.businessId, planCode })
            toast({ title: `${business.name} is now on ${target?.name}`, variant: 'success' })
          } catch (err) {
            toast({ title: errorMessage(err, 'We could not change the plan. Try again.'), variant: 'error' })
            throw err
          }
        }}
      />
    </div>
  )
}

function Screens({ business, tenantId }) {
  const update = useUpdateSubscription(tenantId)
  const toast = useToast()
  const [open, setOpen] = useState(() => Object.fromEntries(business.screens.map((s) => [s.key, s.open])))
  const closed = business.screens.filter((s) => s.closable && !open[s.key]).map((s) => s.key)
  const changed = closed.length !== business.closedScreens.length || closed.some((s) => !business.closedScreens.includes(s))

  async function save(e) {
    e.preventDefault()
    try {
      await update.mutateAsync({ businessId: business.businessId, closedScreens: closed })
      toast({ title: 'Screens saved', variant: 'success' })
    } catch (err) {
      toast({ title: errorMessage(err, 'We could not save the screens. Try again.'), variant: 'error' })
    }
  }

  return (
    <form onSubmit={save}>
      <fieldset>
        <legend className="text-sm font-semibold text-text-strong">Screens in the business dashboard</legend>
        <ul className="mt-2 grid gap-1 sm:grid-cols-2">
          {business.screens.map((s) => (
            <li key={s.key} className="flex min-h-11 items-center gap-2 text-sm">
              {s.closable ? (
                <label className="flex items-center gap-2 text-text">
                  <input type="checkbox" checked={open[s.key]} onChange={(e) => setOpen((o) => ({ ...o, [s.key]: e.target.checked }))} className="size-4" />
                  {s.label}
                  <span className="text-xs text-text-2">{open[s.key] ? 'Open' : 'Closed'}</span>
                </label>
              ) : (
                <span className={s.inPlan ? 'text-text' : 'text-text-2'}>
                  {s.label} <span className="text-xs text-text-2">{s.inPlan ? 'Always in this plan' : 'Not in this plan'}</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      </fieldset>
      <Button type="submit" variant="secondary" className="mt-3" disabled={!changed} loading={update.isPending}>
        Save screens
      </Button>
    </form>
  )
}

function CreateOwner({ tenantId }) {
  const create = useCreateUser()
  const toast = useToast()
  return (
    <FormDialog
      trigger="Create owner account"
      title="Create the owner account"
      description="The owner gets an email to sign in (simulated for now), sees every business of this account and invites their staff."
      submitLabel="Create owner"
      onSubmit={async (form) => {
        await create.mutateAsync({ name: form.get('name'), email: form.get('email'), role: 'owner', tenantId })
        toast({ title: 'Owner account created', variant: 'success' })
      }}
    >
      {(errors) => (
        <>
          <Field id="owner-name" name="name" label="Name" autoComplete="off" error={errors.name} />
          <Field id="owner-email" name="email" type="email" label="Work email" autoComplete="off" error={errors.email} />
        </>
      )}
    </FormDialog>
  )
}

export function AccessPanel({ tenant }) {
  const access = useAccess(tenant.id)
  if (access.isPending) return <Skeleton className="h-64" />
  if (access.error?.status === 404) return <EmptyState title="No business dashboard" message="This is Deskavo's own account: it works in the lead panel." />
  if (access.isError) return <ErrorState title="We could not load dashboard access" action={{ label: 'Try again', onClick: () => access.refetch() }} />
  const { businesses, owners, plans } = access.data

  return (
    <div className="space-y-6">
      <section aria-labelledby="access-owner" className="rounded-card border border-line-1 bg-page p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="access-owner" className="font-display text-lg font-semibold text-text-strong">
            Owner
          </h2>
          <CreateOwner tenantId={tenant.id} />
        </div>
        {owners.length ? (
          <ul className="mt-2 space-y-1 text-sm">
            {owners.map((o) => (
              <li key={o.id}>
                <span className="font-medium text-text-strong">{o.name}</span> <span className="text-text-2">· {o.email} · two-step {o.mfaEnabled ? 'on' : 'off'}{o.status === 'suspended' ? ' · suspended' : ''}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-text-2">No owner account yet. Create one so the subscriber can sign in.</p>
        )}
      </section>

      {businesses.map((b) => (
        <section key={b.businessId} aria-labelledby={`access-${b.businessId}`} className="space-y-4 rounded-card border border-line-1 bg-page p-4 sm:p-5">
          <div>
            <h2 id={`access-${b.businessId}`} className="font-display text-lg font-semibold text-text-strong">
              {b.name}
            </h2>
            <p className="text-sm text-text-2">
              {b.planName ?? b.planCode} (version {b.planVersion}) · active since {formatDate(b.activationDate)}
            </p>
          </div>
          <PlanChange key={`${b.planCode}-${b.planVersion}`} business={b} plans={plans} tenantId={tenant.id} />
          <Screens key={`${b.planCode}-${b.closedScreens.join()}`} business={b} tenantId={tenant.id} />
          <div>
            <h3 className="text-sm font-semibold text-text-strong">Agents in this plan</h3>
            <ul className="mt-2 flex flex-wrap gap-2">
              {b.agents.map((a) => (
                <li key={a.key}>
                  <StateChip label={a.label} state={a.state} />
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-text-2">Switch channels on or off in the Channels tab.</p>
          </div>
        </section>
      ))}
    </div>
  )
}
