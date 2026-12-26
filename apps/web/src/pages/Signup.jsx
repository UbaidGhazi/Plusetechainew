import { useEffect, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { useSearchParams } from 'react-router'
import { PLANS, formatCad, planRequestFormSchema, setupText } from '@pulse/shared'
import { Button } from '../components/ui/Button.jsx'
import { Field } from '../components/ui/Field.jsx'
import { api, ApiError } from '../lib/apiClient.js'
import { Navbar } from '../features/landing/Navbar.jsx'
import { Footer } from '../features/landing/Footer.jsx'
import { BRAND } from '../features/landing/content.js'
import { TIME_ZONES, zoneLabel } from '../features/admin/labels.js'
import { cx } from '../lib/cx.js'
import { usePageMeta } from '../lib/seo.js'
import { useHydrated } from '../lib/useHydrated.js'

// /signup (step 6): a visitor asks for a plan. This creates a request, not an account: Deskavo
// reviews it, then creates the account and emails the owner an invite. ?plan=<code> (from
// /pricing) preselects the plan. Only plans available now can be chosen. Where card payments are on, the visitor then
// pays on Stripe's page and comes back to ?paid=<reference>.

const LIVE = PLANS.filter((p) => !p.comingSoon)
const browserZone = () => {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
    return TIME_ZONES.includes(tz) ? tz : 'America/Toronto'
  } catch {
    return 'America/Toronto'
  }
}
const EMPTY = { planCode: '', name: '', email: '', phone: '', businessName: '', timeZone: 'America/Toronto', note: '', consent: false, website: '' }
const FIELDS = new Set(Object.keys(EMPTY))
const NETWORK = 'We could not send your request. Check your connection and try again.'

const NEXT_STEPS = [
  'A member of our team contacts you within 24 business hours.',
  'Once approved, the owner gets an email invite to sign in.',
  'You add your hours, answers to common questions and where callbacks go, then submit for activation.',
  'Deskavo checks the setup and switches your agent on.',
]

/** Stripe's test mode: said wherever a card is asked for, so nobody thinks they paid. */
function TestMode({ children, className }) {
  return (
    <p className={cx('rounded-control bg-due-bg px-4 py-2.5 text-sm text-due-ink', className)}>
      <strong>Test mode.</strong> {children}
    </p>
  )
}

function NextSteps() {
  return (
    <>
      <h2 className="mt-10 text-lg font-semibold">What happens next</h2>
      <ol className="mx-auto mt-3 max-w-xl list-decimal space-y-2 pl-5 text-left text-text">
        {NEXT_STEPS.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
    </>
  )
}

export default function Signup() {
  const [params] = useSearchParams()
  const planParam = params.get('plan')
  const hydrated = useHydrated() // the ready-made page knows no address: it always shows the form first
  const paidRef = hydrated ? params.get('paid') : null
  const emailed = params.get('email') === '1'
  const [key, setKey] = useState(null)
  const [banner, setBanner] = useState(null)
  const doneRef = useRef(null)
  const { register, handleSubmit, setValue, setError, control, formState: { errors, submitCount } } = useForm({
    resolver: zodResolver(planRequestFormSchema),
    defaultValues: EMPTY,
    shouldFocusError: true,
  })

  usePageMeta('/signup')
  useEffect(() => {
    if (LIVE.some((p) => p.code === planParam)) setValue('planCode', planParam)
    setValue('timeZone', browserZone())
  }, [setValue, planParam])

  const send = useMutation({
    mutationFn: (body) => api('/plan-requests', { method: 'POST', body }),
    retry: false,
    onSuccess: () => {
      setKey(null)
      setBanner(null)
    },
    onError: (err) => {
      const fields = err instanceof ApiError && err.status === 422 ? Object.entries(err.body?.error?.fieldErrors ?? {}).filter(([k]) => FIELDS.has(k)) : []
      fields.forEach(([field, messages], i) => setError(field, { message: messages[0] }, { shouldFocus: i === 0 }))
      setBanner(fields.length ? null : err instanceof ApiError && err.status === 429 ? err.body?.error?.message ?? NETWORK : NETWORK)
    },
  })

  const pay = useMutation({
    mutationFn: (id) => api(`/plan-requests/${id}/checkout`, { method: 'POST', body: {} }),
    retry: false,
    onSuccess: ({ url }) => window.location.assign(url),
  })
  const toPay = send.data?.pay

  useEffect(() => {
    if (send.isSuccess) doneRef.current?.focus()
  }, [send.isSuccess])

  const onSubmit = (values) => {
    const k = key ?? crypto.randomUUID()
    setKey(k)
    send.mutate({ ...values, idempotencyKey: k })
  }
  const planCode = useWatch({ control, name: 'planCode' })
  const chosen = LIVE.find((p) => p.code === planCode)

  return (
    <div className="min-h-dvh bg-page">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-control focus:bg-page focus:px-4 focus:py-3 focus:outline-2 focus:outline-blue">
        Skip to main content
      </a>
      <Navbar />
      <main id="main" className="mx-auto max-w-3xl px-4 py-12 md:py-16">
        {paidRef ? (
          <section aria-labelledby="signup-paid" className="a-fade text-center">
            <h1 id="signup-paid" className="text-3xl font-semibold tracking-[-0.03em] md:text-4xl">Thank you, your payment went through</h1>
            {params.get('test') === '1' && <TestMode className="mt-4">No money was taken.</TestMode>}
            <p className="mt-3 text-text">We will contact you within 24 business hours.{emailed ? ' A confirmation with your details is on its way to your email.' : ''}</p>
            <p className="mt-3 text-text-2">Please keep your reference:</p>
            <p className="mt-2 font-mono text-lg font-semibold text-text-strong">{paidRef.slice(0, 20)}</p>
            <NextSteps />
          </section>
        ) : send.isSuccess ? (
          <section aria-labelledby="signup-done" className="a-fade text-center">
            <h1 id="signup-done" ref={doneRef} tabIndex={-1} className="text-3xl font-semibold tracking-[-0.03em] focus:outline-none md:text-4xl">
              {toPay ? 'Last step: payment' : 'Request received'}
            </h1>
            <p className="mt-3 text-text-2">{toPay ? 'We have your request.' : 'No account has been created yet.'} Your reference:</p>
            <p className="mt-2 font-mono text-lg font-semibold text-text-strong" data-testid="plan-request-reference">
              {send.data.reference}
            </p>
            {toPay && (
              <div className="mx-auto mt-6 max-w-xl">
                {chosen && (
                  <p className="text-text">
                    {chosen.name}: {formatCad(chosen.monthlyCents)} a month{chosen.setupCents ? ` and ${formatCad(chosen.setupCents)} setup, once` : ''}, before tax.
                  </p>
                )}
                {send.data.test && <TestMode className="mt-4">No real money is taken. Use card 4242 4242 4242 4242, any future date and any 3 numbers.</TestMode>}
                <Button className="mt-4" loading={pay.isPending || pay.isSuccess} onClick={() => pay.mutate(toPay)}>
                  Pay by card
                </Button>
                <p className="mt-3 text-sm text-text-2">You pay on Stripe’s secure page. Deskavo never sees your card number. Prefer to talk first? Close this page and we will contact you.</p>
                {pay.isError && (
                  <p role="alert" className="mt-3 text-sm text-danger">
                    {pay.error instanceof ApiError && pay.error.body?.error?.message ? pay.error.body.error.message : 'We could not open the payment page. Try again.'}
                  </p>
                )}
              </div>
            )}
            <NextSteps />
          </section>
        ) : (
          <section aria-labelledby="signup-title">
            <h1 id="signup-title" className="text-3xl font-semibold tracking-[-0.03em] md:text-4xl">
              Choose a plan
            </h1>
            <p className="mt-3 text-text-2">
              Tell us about your business. This sends a request to Deskavo. Your account opens once we have reviewed it, and nothing is charged on this page.
            </p>
            <form noValidate onSubmit={handleSubmit(onSubmit)} className="mt-8 grid gap-4 sm:grid-cols-2 md:gap-5" aria-describedby={banner ? 'signup-banner' : undefined}>
              <Field id="su-plan" label="Plan" as="select" required error={errors.planCode?.message} shakeKey={submitCount} className="sm:col-span-2" {...register('planCode')}>
                <option value="">Choose a plan</option>
                {LIVE.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.name}, {formatCad(p.monthlyCents)} a month
                  </option>
                ))}
              </Field>
              {chosen && (
                <p className="-mt-2 text-sm text-text-2 sm:col-span-2" data-testid="signup-plan-summary">
                  Monthly allowance: {chosen.limitsText}. {setupText(chosen)}.
                </p>
              )}
              <Field id="su-name" label="Your name" autoComplete="name" required error={errors.name?.message} shakeKey={submitCount} {...register('name')} />
              <Field id="su-email" label="Work email" type="email" autoComplete="email" required help="The owner account will use this email." error={errors.email?.message} shakeKey={submitCount} {...register('email')} />
              <Field id="su-phone" label="Phone (optional)" type="tel" autoComplete="tel" error={errors.phone?.message} shakeKey={submitCount} {...register('phone')} />
              <Field id="su-business" label="Business name" autoComplete="organization" required error={errors.businessName?.message} shakeKey={submitCount} {...register('businessName')} />
              <Field id="su-tz" label="Time zone" as="select" error={errors.timeZone?.message} shakeKey={submitCount} {...register('timeZone')}>
                {TIME_ZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {zoneLabel(tz)}
                  </option>
                ))}
              </Field>
              <Field id="su-note" label="Anything we should know? (optional)" as="textarea" help="Up to 1,000 characters." error={errors.note?.message} shakeKey={submitCount} className="sm:col-span-2" {...register('note')} />

              <div className="sm:col-span-2">
                <label htmlFor="su-consent" className="flex min-h-11 cursor-pointer items-start gap-3 py-1 text-sm text-text">
                  <input
                    id="su-consent"
                    type="checkbox"
                    aria-invalid={errors.consent ? true : undefined}
                    aria-describedby={errors.consent ? 'su-consent-error' : undefined}
                    className="mt-0.5 size-5 shrink-0 accent-dark-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
                    {...register('consent')}
                  />
                  <span>
                    Deskavo may contact me about this request. <span className="text-text-2">(required)</span>
                  </span>
                </label>
                {errors.consent && (
                  <p id="su-consent-error" className="mt-1 text-sm text-danger">
                    {errors.consent.message}
                  </p>
                )}
              </div>

              {/* Spam trap: hidden from people and screen readers; bots tend to fill it in. */}
              <div aria-hidden="true" className="absolute -left-[9999px] size-px overflow-hidden">
                <label htmlFor="su-website">Website</label>
                <input id="su-website" type="text" tabIndex={-1} autoComplete="off" {...register('website')} />
              </div>

              <div className="sm:col-span-2">
                {banner && (
                  <p id="signup-banner" role="alert" className="a-fade mb-4 rounded-control border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger">
                    {banner}
                  </p>
                )}
                <Button type="submit" loading={send.isPending} className="w-full justify-center sm:w-auto">
                  {send.isPending ? 'Sending…' : 'Send plan request'}
                </Button>
                <p role="status" className="sr-only">
                  {send.isPending ? 'Sending your request' : ''}
                </p>
              </div>
            </form>
          </section>
        )}
      </main>
      <Footer />
    </div>
  )
}
