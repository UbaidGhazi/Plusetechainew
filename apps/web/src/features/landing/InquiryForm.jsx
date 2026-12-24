import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { COMPLAINT_TOPICS, GROWTH_OFFERS, PLANS, complaintFormSchema, inquiryFormSchema } from '@pulse/shared'
import { Button } from '../../components/ui/Button.jsx'
import { Field } from '../../components/ui/Field.jsx'
import { api, ApiError } from '../../lib/apiClient.js'
import { cx } from '../../lib/cx.js'
import { COMPLAINT_COPY, FORM_COPY } from './content.js'

const EMPTY = { name: '', email: '', phone: '', businessName: '', package: '', complaintTopic: '', request: '', consent: false, website: '' }
const FORM_FIELDS = new Set(Object.keys(EMPTY))

/**
 * Spec 9 inquiry form. States: idle, validating (client), sending (button disabled), success
 * (reference shown), duplicate (same success message), error (input kept, retry offered).
 * One idempotency key per submission: kept across retries, replaced after success.
 * ?package=<code> in the address (from /pricing) preselects that package.
 * complaint: the /complaint page's version, with a topic instead of a package.
 * It opens in the demo dialog (DemoCta.jsx), which passes its own title and description
 * components so the dialog is named by the form's heading; focus starts on the Name field.
 */
export function InquiryForm({ Heading = 'h2', Description = 'p', autoFocus = true, complaint = false }) {
  const copy = complaint ? COMPLAINT_COPY : FORM_COPY
  const [idempotencyKey, setIdempotencyKey] = useState(null)
  const successRef = useRef(null)
  const [banner, setBanner] = useState(null) // error message shown above the submit button

  const {
    register,
    handleSubmit,
    setValue,
    setFocus,
    setError,
    reset,
    formState: { errors, submitCount },
  } = useForm({ resolver: zodResolver(complaint ? complaintFormSchema : inquiryFormSchema), defaultValues: EMPTY, shouldFocusError: true })

  const send = useMutation({
    mutationFn: (body) => api('/inquiries', { method: 'POST', body }),
    retry: false,
    onSuccess: () => {
      setIdempotencyKey(null) // the next submission is a new one
      setBanner(null)
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 422 && error.body?.error?.fieldErrors) {
        const fields = Object.entries(error.body.error.fieldErrors).filter(([k]) => FORM_FIELDS.has(k))
        fields.forEach(([field, messages], i) => setError(field, { message: messages[0] }, { shouldFocus: i === 0 }))
        setBanner(fields.length ? null : copy.networkError)
        return
      }
      setBanner(error instanceof ApiError && error.status === 429 ? error.body?.error?.message ?? copy.networkError : copy.networkError)
    },
  })

  const onSubmit = (values) => {
    const key = idempotencyKey ?? crypto.randomUUID()
    setIdempotencyKey(key)
    send.mutate({ ...values, idempotencyKey: key })
  }

  function startOver() {
    send.reset()
    reset(EMPTY)
    setIdempotencyKey(null)
    setBanner(null)
  }

  // A plan's "Request a demo" links here as /demo?package=<code>: pick that package. In a dialog
  // the form opens with focus on the Name field; on the /demo page it does not jump there.
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('package')
    if ([...PLANS, ...GROWTH_OFFERS].some((p) => p.code === code)) setValue('package', code)
    if (!autoFocus) return
    const id = setTimeout(() => setFocus('name'))
    return () => clearTimeout(id)
  }, [setValue, setFocus, autoFocus])

  useEffect(() => {
    if (send.isSuccess) successRef.current?.focus()
  }, [send.isSuccess])

  const sending = send.isPending

  return (
    <div>
        <Heading className="pr-12 text-2xl font-semibold tracking-tight text-text-strong md:text-3xl">{copy.title}</Heading>
        <Description className="mt-2 text-sm text-text-2 md:text-base">{copy.text}</Description>

        {send.isSuccess ? (
          <div className="a-fade mt-8 text-center">
            <svg aria-hidden="true" viewBox="0 0 48 48" className="a-check mx-auto size-12 text-booked-ink">
              <circle cx="24" cy="24" r="22" fill="none" stroke="currentColor" strokeWidth="2" opacity="0.25" />
              <path d="M14 25l7 7 13-15" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <h3 ref={successRef} tabIndex={-1} className="mt-4 text-xl font-semibold focus:outline-none">
              {copy.successTitle}
            </h3>
            <p className="mt-2 text-text-2">{copy.successText}</p>
            <p className="mt-2 font-mono text-lg font-semibold text-text-strong" data-testid="inquiry-reference">
              {send.data.reference}
            </p>
            <Button variant="secondary" className="mt-6" onClick={startOver}>{copy.another}</Button>
          </div>
        ) : (
          <form noValidate onSubmit={handleSubmit(onSubmit)} className="mt-6 grid gap-4 sm:grid-cols-2 md:mt-8 md:gap-5" aria-describedby={banner ? 'demo-banner' : undefined}>
            <Field id="inq-name" label="Name" autoComplete="name" required error={errors.name?.message} shakeKey={submitCount} className="sm:col-span-2" {...register('name')} />
            <Field id="inq-email" label="Email" type="email" autoComplete="email" help="Email or phone is required." error={errors.email?.message} shakeKey={submitCount} {...register('email')} />
            <Field id="inq-phone" label="Phone" type="tel" autoComplete="tel" error={errors.phone?.message} shakeKey={submitCount} {...register('phone')} />
            <Field id="inq-business" label="Business name (optional)" autoComplete="organization" error={errors.businessName?.message} shakeKey={submitCount} {...register('businessName')} />
            {complaint ? (
              <Field id="inq-topic" label="What is it about?" as="select" required error={errors.complaintTopic?.message} shakeKey={submitCount} {...register('complaintTopic')}>
                <option value="">Choose one</option>
                {COMPLAINT_TOPICS.map((t) => <option key={t}>{t}</option>)}
              </Field>
            ) : (
              <Field id="inq-package" label="Package (optional)" as="select" error={errors.package?.message} shakeKey={submitCount} {...register('package')}>
                <option value="">Not sure yet</option>
                {PLANS.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
                {GROWTH_OFFERS.map((o) => <option key={o.code} value={o.code}>GrowthOS: {o.name}</option>)}
              </Field>
            )}
            <Field id="inq-request" label={complaint ? 'What happened?' : 'What do you need?'} as="textarea" required help={`Up to ${complaint ? '800' : '1,000'} characters.`} error={errors.request?.message} shakeKey={submitCount} className="sm:col-span-2" {...register('request')} />

            <div className="sm:col-span-2">
              <label htmlFor="inq-consent" className="flex min-h-11 cursor-pointer items-start gap-3 py-1 text-sm text-text">
                <input
                  id="inq-consent"
                  type="checkbox"
                  aria-invalid={errors.consent ? true : undefined}
                  aria-describedby={errors.consent ? 'inq-consent-error' : undefined}
                  className="mt-0.5 size-5 shrink-0 accent-dark-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
                  {...register('consent')}
                />
                <span>{copy.consent} <span className="text-text-2">(required)</span></span>
              </label>
              {errors.consent && (
                <p id="inq-consent-error" className="mt-1 text-sm text-danger">{errors.consent.message}</p>
              )}
            </div>

            {/* Spam trap: hidden from people and screen readers; bots tend to fill it in. */}
            <div aria-hidden="true" className="absolute -left-[9999px] size-px overflow-hidden">
              <label htmlFor="inq-website">Website</label>
              <input id="inq-website" type="text" tabIndex={-1} autoComplete="off" {...register('website')} />
            </div>

            <div className="sm:col-span-2">
              {banner && (
                <p id="demo-banner" role="alert" className="a-fade mb-4 rounded-control border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger">
                  {banner}
                </p>
              )}
              <Button type="submit" loading={sending} className={cx('w-full justify-center sm:w-auto')}>
                {sending ? copy.sending : banner ? copy.retry : copy.submit}
              </Button>
              <p role="status" className="sr-only">{sending ? copy.sending : ''}</p>
            </div>
          </form>
        )}
    </div>
  )
}
