import { useFieldArray, useForm, useWatch } from 'react-hook-form'
import { MAX_FAQS, activationRequestSchema } from '@pulse/shared'
import { Button, Field, useToast } from '../../components/ui/index.js'
import { useSetup, useSubmitActivation } from '../../features/app/api.js'
import { Card, QueryState } from '../../features/app/parts.jsx'
import { errorMessage, fieldErrorsOf } from '../../features/app/errors.js'
import { TIME_ZONES, zoneLabel } from '../../features/admin/labels.js'
import { formatDateTime } from '../../features/leads/labels.js'
import { PageHeader } from '../../layouts/PageHeader.jsx'
import { useTitle } from '../../lib/useTitle.js'

// /app/setup (step 6): a new account's owner adds each business's hours, FAQs, callback inbox and
// fallback destination, then submits it all for activation. Nothing goes live until Deskavo
// approves: then the FAQs are published and the plan's channels switch on.

const DAYS = [
  ['mon', 'Monday'],
  ['tue', 'Tuesday'],
  ['wed', 'Wednesday'],
  ['thu', 'Thursday'],
  ['fri', 'Friday'],
  ['sat', 'Saturday'],
  ['sun', 'Sunday'],
]
const WEEKDAY = { open: true, from: '09:00', to: '17:00' }
const toHoursForm = (hours) =>
  Object.fromEntries(DAYS.map(([d], i) => [d, hours?.[d] ? { open: true, from: hours[d].open, to: hours[d].close } : hours ? { ...WEEKDAY, open: false } : { ...WEEKDAY, open: i < 5 }]))
const fromHoursForm = (form) => Object.fromEntries(DAYS.map(([d]) => [d, form[d].open ? { open: form[d].from, close: form[d].to } : null]))

const toForm = (b) => ({
  businessId: b.id,
  timeZone: b.timeZone,
  hours: toHoursForm(b.hours),
  callbackInbox: b.callbackInbox ?? '',
  fallbackDestination: b.fallbackDestination ?? '',
  faqs: [{ question: '', answer: '' }],
})

export default function Setup() {
  useTitle('Set up your account')
  const setup = useSetup()
  return (
    <section aria-labelledby="setup-title" className="space-y-6">
      <PageHeader
        id="setup-title"
        title="Set up your account"
        eyebrow="Dashboard"
        description="Add your hours, answers to common questions and where callbacks go. Deskavo checks it, then switches your agent on."
      />
      <QueryState query={setup} label="your setup">
        {(data) => (data.submittedAt ? <Waiting data={data} /> : <SetupForm data={data} />)}
      </QueryState>
    </section>
  )
}

function Waiting({ data }) {
  return (
    <Card title="Sent for activation">
      <p className="text-text">
        You sent your setup on {formatDateTime(data.submittedAt)}. Deskavo is checking it. Your agent goes live when it is approved; your dashboard opens then.
      </p>
    </Card>
  )
}

function SetupForm({ data }) {
  const submit = useSubmitActivation()
  const toast = useToast()
  const form = useForm({ defaultValues: { businesses: data.businesses.map(toForm) } })
  const { errors, isSubmitting } = form.formState

  const onSubmit = form.handleSubmit(async (v) => {
    const body = { businesses: v.businesses.map((b) => ({ ...b, hours: fromHoursForm(b.hours) })) }
    const parsed = activationRequestSchema.safeParse(body)
    if (!parsed.success) {
      parsed.error.issues.forEach((issue, i) => {
        const [, index, field, ...rest] = issue.path
        // Hours problems are shown once for the business, not per day.
        const name = field === 'hours' ? `businesses.${index}.hours` : ['businesses', index, field, ...rest].join('.')
        form.setError(name, { message: issue.message }, { shouldFocus: i === 0 })
      })
      return
    }
    try {
      await submit.mutateAsync(parsed.data)
      toast({ title: 'Setup sent to Deskavo', description: 'We will let you know when your agent is live.', variant: 'success' })
    } catch (err) {
      const fields = fieldErrorsOf(err)
      if (fields.faqs) form.setError('businesses.0.faqs', { message: fields.faqs }, { shouldFocus: true })
      else toast({ title: Object.values(fields)[0] ?? errorMessage(err, 'We could not send your setup. Try again.'), variant: 'error' })
    }
  })

  return (
    <form noValidate onSubmit={onSubmit} className="space-y-6">
      {data.businesses.map((b, i) => (
        <BusinessSetup key={b.id} business={b} index={i} form={form} errors={errors.businesses?.[i]} />
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" loading={isSubmitting}>
          Submit for activation
        </Button>
        <p className="text-sm text-text-2">You cannot change this while Deskavo reviews it.</p>
      </div>
    </form>
  )
}

const inputClass = 'h-10 rounded-control border border-input-line px-2 text-sm focus:outline-2 focus:outline-offset-1 focus:outline-blue'

function BusinessSetup({ business, index, form, errors }) {
  const p = `businesses.${index}`
  const id = `s-${business.id}`
  const hours = useWatch({ control: form.control, name: `${p}.hours` })
  const faqs = useFieldArray({ control: form.control, name: `${p}.faqs` })
  const limit = Math.min(business.faqLimit ?? MAX_FAQS, MAX_FAQS)
  const zones = TIME_ZONES.includes(business.timeZone) ? TIME_ZONES : [business.timeZone, ...TIME_ZONES]

  return (
    <Card title={business.name}>
      <div className="space-y-6">
        <p className="text-sm text-text-2">Plan: {business.planName}</p>
        <Field id={`${id}-tz`} as="select" label="Time zone" error={errors?.timeZone?.message} {...form.register(`${p}.timeZone`)}>
          {zones.map((tz) => (
            <option key={tz} value={tz}>
              {zoneLabel(tz)}
            </option>
          ))}
        </Field>

        <fieldset aria-describedby={errors?.hours ? `${id}-hours-error` : undefined}>
          <legend className="mb-2 text-sm font-medium text-text">Opening hours</legend>
          <ul className="space-y-2">
            {DAYS.map(([d, label]) => (
              <li key={d} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <label className="flex min-h-11 w-32 items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4 accent-blue focus:outline-2 focus:outline-offset-2 focus:outline-blue" {...form.register(`${p}.hours.${d}.open`)} />
                  {label}
                </label>
                {hours?.[d]?.open ? (
                  <span className="flex items-center gap-2">
                    <label className="sr-only" htmlFor={`${id}-${d}-from`}>
                      {label} opens
                    </label>
                    <input id={`${id}-${d}-from`} type="time" className={inputClass} {...form.register(`${p}.hours.${d}.from`)} />
                    <span aria-hidden="true">–</span>
                    <label className="sr-only" htmlFor={`${id}-${d}-to`}>
                      {label} closes
                    </label>
                    <input id={`${id}-${d}-to`} type="time" className={inputClass} {...form.register(`${p}.hours.${d}.to`)} />
                  </span>
                ) : (
                  <span className="text-sm text-text-2">Closed</span>
                )}
              </li>
            ))}
          </ul>
          {errors?.hours?.message && (
            <p id={`${id}-hours-error`} className="mt-1 text-sm text-danger">
              {errors.hours.message}
            </p>
          )}
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id={`${id}-inbox`}
            type="email"
            label="Callback inbox"
            help="Callback requests and new leads are emailed here."
            error={errors?.callbackInbox?.message}
            {...form.register(`${p}.callbackInbox`)}
          />
          <Field
            id={`${id}-fallback`}
            label="Fallback destination"
            help="A phone number or email for calls and chats when the agent is off."
            error={errors?.fallbackDestination?.message}
            {...form.register(`${p}.fallbackDestination`)}
          />
        </div>

        <div className="space-y-3">
          <div>
            <h3 className="font-medium text-text-strong">Answers to common questions</h3>
            <p className="text-sm text-text-2">The agent answers with these. Your plan includes up to {limit}.</p>
          </div>
          {faqs.fields.map((f, i) => (
            <fieldset key={f.id} className="space-y-3 rounded-card border border-line-2 p-3">
              <legend className="px-1 text-sm font-medium text-text">FAQ {i + 1}</legend>
              <Field id={`${id}-q-${i}`} label="Question" error={errors?.faqs?.[i]?.question?.message} {...form.register(`${p}.faqs.${i}.question`)} />
              <Field id={`${id}-a-${i}`} as="textarea" label="Answer" error={errors?.faqs?.[i]?.answer?.message} {...form.register(`${p}.faqs.${i}.answer`)} />
              {faqs.fields.length > 1 && (
                <Button variant="secondary" onClick={() => faqs.remove(i)}>
                  Remove FAQ {i + 1}
                </Button>
              )}
            </fieldset>
          ))}
          {(errors?.faqs?.message || errors?.faqs?.root?.message) && <p className="text-sm text-danger">{errors.faqs.message ?? errors.faqs.root.message}</p>}
          {faqs.fields.length < limit && (
            <Button variant="secondary" onClick={() => faqs.append({ question: '', answer: '' })}>
              Add FAQ
            </Button>
          )}
        </div>
      </div>
    </Card>
  )
}
