import { Link } from 'react-router'
import { Field, useToast } from '../../components/ui/index.js'
import { useBusinesses, useChangeRequest } from '../../features/app/api.js'
import { Card, FormDialog, QueryState, RequestList, StateChip } from '../../features/app/parts.jsx'
import { TENANT_STATUS_CLASSES, TENANT_STATUS_LABELS, TIME_ZONES, zoneLabel } from '../../features/admin/labels.js'
import { PageHeader } from '../../layouts/PageHeader.jsx'
import { cx } from '../../lib/cx.js'
import { useTitle } from '../../lib/useTitle.js'

// /app/businesses (owners): each business with its plan, status and agents. "Add business" sends a
// request to Deskavo, which creates it on the chosen plan; nothing is created here.

function AddBusiness({ plans }) {
  const request = useChangeRequest()
  const toast = useToast()
  return (
    <FormDialog
      trigger="Add business"
      triggerVariant="primary"
      title="Add a business or location"
      description="Deskavo sets it up on the plan you choose and lets you know when it is ready. Nothing is charged automatically."
      submitLabel="Send request"
      onSubmit={async (form) => {
        await request.mutateAsync({
          kind: 'new_business',
          details: { name: form.get('name'), planCode: form.get('planCode'), timeZone: form.get('timeZone'), note: form.get('note') || undefined },
        })
        toast({ title: 'Request sent to Deskavo', variant: 'success' })
      }}
    >
      {(errors) => (
        <>
          <Field id="nb-name" name="name" label="Business or location name" error={errors.name} required />
          <Field id="nb-plan" name="planCode" label="Plan" as="select" error={errors.planCode} defaultValue={plans[0]?.code}>
            {plans.map((p) => (
              <option key={p.code} value={p.code}>
                {p.name}
              </option>
            ))}
          </Field>
          <Field id="nb-tz" name="timeZone" label="Time zone" as="select" defaultValue="America/Toronto">
            {TIME_ZONES.map((tz) => (
              <option key={tz} value={tz}>
                {zoneLabel(tz)}
              </option>
            ))}
          </Field>
          <Field id="nb-note" name="note" label="Anything Deskavo should know (optional)" as="textarea" error={errors.note} />
        </>
      )}
    </FormDialog>
  )
}

export default function Businesses() {
  useTitle('Businesses')
  const businesses = useBusinesses()
  return (
    <section aria-labelledby="businesses-title" className="space-y-6">
      <QueryState query={businesses} label="your businesses">
        {(data) => (
          <>
            <PageHeader
              id="businesses-title"
              title="Businesses"
              eyebrow="Dashboard"
              tint="price-peach"
              description="Your businesses, their plans and agents. New businesses and locations are set up by Deskavo."
              actions={<AddBusiness plans={data.plans} />}
            />
            <ul className="grid gap-4 lg:grid-cols-2">
              {data.items.map((b) => (
                <li key={b.id}>
                  <Card
                    title={
                      <Link to={b.id} className="underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-blue">
                        {b.name}
                      </Link>
                    }
                    actions={<span className={cx('rounded-pill px-2.5 py-1 text-xs font-medium', TENANT_STATUS_CLASSES[b.status])}>{TENANT_STATUS_LABELS[b.status]}</span>}
                  >
                    <p className="text-sm text-text-2">
                      {b.planName ?? 'No plan'} · {zoneLabel(b.timeZone)}
                    </p>
                    <ul aria-label={`Agents for ${b.name}`} className="mt-3 flex flex-wrap gap-2">
                      {b.agents.map((a) => (
                        <li key={a.key}>
                          <StateChip label={a.label} state={a.state} />
                        </li>
                      ))}
                    </ul>
                  </Card>
                </li>
              ))}
            </ul>
            <Card title="Requests for new businesses">
              <RequestList requests={data.requests} empty="No new business requests." describe={(r) => r.details?.name} />
            </Card>
          </>
        )}
      </QueryState>
    </section>
  )
}
