import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { Button, Field, useToast } from '../../components/ui/index.js'
import { useBusiness, useChangeRequest, useUpdateHours } from '../../features/app/api.js'
import { Card, FormDialog, QueryState, RequestList } from '../../features/app/parts.jsx'
import { errorMessage } from '../../features/app/errors.js'
import { TIME_ZONES, zoneLabel } from '../../features/admin/labels.js'
import { formatDateTime } from '../../features/leads/labels.js'
import { ApiError } from '../../lib/apiClient.js'
import { useTitle } from '../../lib/useTitle.js'

// /app/businesses/:id (owners): profile, hours and time zone (the owner's to change), approved
// FAQs, callback inbox and fallback destination. FAQ and routing changes go to Deskavo as requests.

const DAYS = [
  ['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday'],
]

function HoursForm({ business }) {
  const update = useUpdateHours()
  const toast = useToast()
  const [hours, setHours] = useState(() => Object.fromEntries(DAYS.map(([d]) => [d, business.hours?.[d] ?? null])))
  const [timeZone, setTimeZone] = useState(business.timeZone)
  const set = (day, value) => setHours((h) => ({ ...h, [day]: value }))

  async function save(e) {
    e.preventDefault()
    try {
      await update.mutateAsync({ id: business.id, hours, timeZone })
      toast({ title: 'Hours saved', variant: 'success' })
    } catch (err) {
      toast({ title: errorMessage(err, 'We could not save the hours. Check them and try again.'), variant: 'error' })
    }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <Field id="bd-tz" label="Time zone" as="select" value={timeZone} onChange={(e) => setTimeZone(e.target.value)}>
        {TIME_ZONES.map((tz) => (
          <option key={tz} value={tz}>
            {zoneLabel(tz)}
          </option>
        ))}
      </Field>
      <fieldset>
        <legend className="text-sm font-semibold text-text-strong">Opening hours</legend>
        <ul className="mt-2 space-y-2">
          {DAYS.map(([day, label]) => {
            const open = hours[day] != null
            return (
              <li key={day} className="flex flex-wrap items-center gap-3">
                <label className="flex min-h-11 w-36 items-center gap-2 text-sm text-text">
                  <input type="checkbox" checked={open} onChange={(e) => set(day, e.target.checked ? { open: '09:00', close: '17:00' } : null)} className="size-4" />
                  {label}
                </label>
                {open ? (
                  <>
                    <label className="sr-only" htmlFor={`${day}-open`}>{`${label} opens`}</label>
                    <input id={`${day}-open`} type="time" value={hours[day].open} onChange={(e) => set(day, { ...hours[day], open: e.target.value })} className="h-11 rounded-control border border-line-2 bg-page px-2 text-sm" />
                    <span aria-hidden="true">–</span>
                    <label className="sr-only" htmlFor={`${day}-close`}>{`${label} closes`}</label>
                    <input id={`${day}-close`} type="time" value={hours[day].close} onChange={(e) => set(day, { ...hours[day], close: e.target.value })} className="h-11 rounded-control border border-line-2 bg-page px-2 text-sm" />
                  </>
                ) : (
                  <span className="text-sm text-text-2">Closed</span>
                )}
              </li>
            )
          })}
        </ul>
      </fieldset>
      <Button type="submit" loading={update.isPending}>
        Save hours
      </Button>
    </form>
  )
}

function RoutingRequest({ business }) {
  const request = useChangeRequest()
  const toast = useToast()
  return (
    <FormDialog
      trigger="Request a change"
      title="Change callback inbox or fallback"
      description="Deskavo checks the change with you before it goes live, so calls and chats are never lost."
      submitLabel="Send request"
      onSubmit={async (form) => {
        await request.mutateAsync({
          kind: 'routing',
          businessId: business.id,
          details: { callbackInbox: form.get('callbackInbox'), fallbackDestination: form.get('fallbackDestination'), note: form.get('note') || undefined },
        })
        toast({ title: 'Request sent to Deskavo', variant: 'success' })
      }}
    >
      {(errors) => (
        <>
          <Field id="rt-inbox" name="callbackInbox" type="email" label="Callback inbox" defaultValue={business.callbackInbox ?? ''} error={errors.callbackInbox} />
          <Field id="rt-fallback" name="fallbackDestination" label="Fallback destination" help="Where calls and chats go when the AI is off or at the limit." defaultValue={business.fallbackDestination ?? ''} error={errors.fallbackDestination} />
          <Field id="rt-note" name="note" label="Note (optional)" as="textarea" />
        </>
      )}
    </FormDialog>
  )
}

function FaqRequest({ business }) {
  const request = useChangeRequest()
  const toast = useToast()
  const [items, setItems] = useState(() => business.faqs?.items?.length ? business.faqs.items : [{ question: '', answer: '' }])
  const setItem = (i, key, value) => setItems((list) => list.map((it, j) => (j === i ? { ...it, [key]: value } : it)))
  return (
    <FormDialog
      trigger="Send FAQs for approval"
      title="FAQs for approval"
      description={`Up to ${business.faqLimit} on your plan. The AI answers only from approved FAQs; Deskavo reviews them first.`}
      submitLabel="Send for approval"
      onSubmit={async () => {
        await request.mutateAsync({ kind: 'faqs', businessId: business.id, details: { items: items.filter((it) => it.question.trim() || it.answer.trim()) } })
        toast({ title: 'FAQs sent for approval', variant: 'success' })
      }}
    >
      <ol className="space-y-4">
        {items.map((it, i) => (
          <li key={i} className="space-y-2 rounded-control border border-line-1 p-3">
            <Field id={`faq-q-${i}`} label={`Question ${i + 1}`} value={it.question} maxLength={200} onChange={(e) => setItem(i, 'question', e.target.value)} />
            <Field id={`faq-a-${i}`} label={`Answer ${i + 1}`} as="textarea" value={it.answer} maxLength={1000} onChange={(e) => setItem(i, 'answer', e.target.value)} />
            <Button variant="secondary" onClick={() => setItems((list) => list.filter((_, j) => j !== i))} disabled={items.length === 1}>
              Remove question {i + 1}
            </Button>
          </li>
        ))}
      </ol>
      <Button variant="secondary" onClick={() => setItems((list) => [...list, { question: '', answer: '' }])} disabled={items.length >= business.faqLimit}>
        Add a question
      </Button>
    </FormDialog>
  )
}

export default function BusinessDetail() {
  const { id } = useParams()
  const business = useBusiness(id)
  useTitle(business.data?.name ?? 'Business')
  const notFound = business.error instanceof ApiError && business.error.status === 404

  return (
    <section aria-labelledby="business-title" className="space-y-6">
      <Link to="/app/businesses" className="text-sm font-medium text-blue-ink underline-offset-4 hover:underline">
        ← All businesses
      </Link>
      {notFound ? (
        <div className="rounded-card border border-line-2 bg-soft px-4 py-10 text-center">
          <h1 id="business-title" className="font-display text-lg font-semibold text-text-strong">
            Business not found
          </h1>
          <p className="mx-auto mt-1 max-w-prose text-sm text-text-2">It may have been removed, or it is not one of yours.</p>
        </div>
      ) : (
        <QueryState query={business} label="this business">
          {(b) => (
            <>
              <div className="dash-hero price-peach rounded-[18px] px-5 py-6 md:px-7">
                <p className="text-xs font-semibold tracking-wide text-text-2 uppercase">{b.planName ?? 'No plan'}</p>
                <h1 id="business-title" className="mt-1 font-display text-2xl font-semibold text-text-strong md:text-3xl">
                  {b.name}
                </h1>
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                <Card title="Hours and time zone">
                  <HoursForm business={b} />
                </Card>
                <div className="space-y-4">
                  <Card title="Routing" actions={<RoutingRequest business={b} />}>
                    <dl className="space-y-2 text-sm">
                      <div>
                        <dt className="font-medium text-text">Callback inbox</dt>
                        <dd className="text-text-2">{b.callbackInbox ?? 'Not set'}</dd>
                      </div>
                      <div>
                        <dt className="font-medium text-text">Fallback destination</dt>
                        <dd className="text-text-2">{b.fallbackDestination ?? 'Not set'}</dd>
                      </div>
                    </dl>
                  </Card>
                  <Card title="Approved FAQs" actions={<FaqRequest business={b} />}>
                    {b.faqs ? (
                      <>
                        <p className="text-xs text-text-2">
                          Version {b.faqs.version}, approved by {b.faqs.approverName} on {formatDateTime(b.faqs.approvedAt)}
                        </p>
                        <dl className="mt-3 space-y-3">
                          {b.faqs.items.map((f) => (
                            <div key={f.question}>
                              <dt className="text-sm font-medium text-text">{f.question}</dt>
                              <dd className="mt-0.5 text-sm text-text-2">{f.answer}</dd>
                            </div>
                          ))}
                        </dl>
                      </>
                    ) : (
                      <p className="text-sm text-text-2">No approved FAQs yet.</p>
                    )}
                  </Card>
                </div>
              </div>
              <Card title="Requests for this business">
                <RequestList requests={b.requests} />
              </Card>
            </>
          )}
        </QueryState>
      )}
    </section>
  )
}
