import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { PLANS, inquiryFormSchema } from '@pulse/shared'
import { Button } from '../../components/ui/Button.jsx'
import { Field } from '../../components/ui/Field.jsx'
import { api, ApiError } from '../../lib/apiClient.js'
import { cx } from '../../lib/cx.js'
import { FORM_COPY } from './content.js'

const EMPTY = { name: '', email: '', phone: '', businessName: '', package: '', request: '', consent: false, website: '' }
const FORM_FIELDS = new Set(Object.keys(EMPTY))

/**
 * Spec 9 inquiry form. States: idle, validating (client), sending (button disabled), success
 * (reference shown), duplicate (same success message), error (input kept, retry offered).
 * One idempotency key per submission: kept across retries, replaced after success.
 * ref.choosePackage(code): used by the package cards to preselect a package and focus the form.
 */
export function InquiryForm({ ref }) {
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
  } = useForm({ resolver: zodResolver(inquiryFormSchema), defaultValues: EMPTY, shouldFocusError: true })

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
        setBanner(fields.length ? null : FORM_COPY.networkError)
        return
      }
      setBanner(error instanceof ApiError && error.status === 429 ? error.body?.error?.message ?? FORM_COPY.networkError : FORM_COPY.networkError)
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

  // A package card's "Request a demo" picks that package and moves focus to the form.
  useImperativeHandle(ref, () => ({
    choosePackage(code) {
      if (send.isSuccess) startOver()
      // After a possible re-render back to the form, set the package and focus the first field.
      setTimeout(() => {
        setValue('package', code)
        setFocus('name')
      })
    },
  }))

  useEffect(() => {
    if (send.isSuccess) successRef.current?.focus()
  }, [send.isSuccess])

  const sending = send.isPending

  return (
    <section id="demo" aria-labelledby="demo-title" className="scroll-mt-16 px-4 py-10 md:py-16">
      <div className="mx-auto max-w-3xl rounded-card border border-line-2 bg-page p-6 md:p-10">
        <h2 id="demo-title" className="text-3xl font-semibold tracking-tight">{FORM_COPY.title}</h2>
        <p className="mt-2 text-text-2">{FORM_COPY.text}</p>

        {send.isSuccess ? (
          <div className="a-fade mt-8 text-center">
            <svg aria-hidden="true" viewBox="0 0 48 48" className="a-check mx-auto size-12 text-booked-ink">
              <circle cx="24" cy="24" r="22" fill="none" stroke="currentColor" strokeWidth="2" opacity="0.25" />
              <path d="M14 25l7 7 13-15" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <h3 ref={successRef} tabIndex={-1} className="mt-4 text-xl font-semibold focus:outline-none">
              {FORM_COPY.successTitle}
            </h3>
            <p className="mt-2 text-text-2">{FORM_COPY.successText}</p>
            <p className="mt-2 font-mono text-lg font-semibold text-text-strong" data-testid="inquiry-reference">
              {send.data.reference}
            </p>
            <Button variant="secondary" className="mt-6" onClick={startOver}>{FORM_COPY.another}</Button>
          </div>
        ) : (
          <form noValidate onSubmit={handleSubmit(onSubmit)} className="mt-8 grid gap-5 md:grid-cols-2" aria-describedby={banner ? 'demo-banner' : undefined}>
            <Field id="inq-name" label="Name" autoComplete="name" required error={errors.name?.message} shakeKey={submitCount} className="md:col-span-2" {...register('name')} />
            <Field id="inq-email" label="Email" type="email" autoComplete="email" help="Email or phone is required." error={errors.email?.message} shakeKey={submitCount} {...register('email')} />
            <Field id="inq-phone" label="Phone" type="tel" autoComplete="tel" error={errors.phone?.message} shakeKey={submitCount} {...register('phone')} />
            <Field id="inq-business" label="Business name (optional)" autoComplete="organization" error={errors.businessName?.message} shakeKey={submitCount} {...register('businessName')} />
            <Field id="inq-package" label="Package (optional)" as="select" error={errors.package?.message} shakeKey={submitCount} {...register('package')}>
              <option value="">Not sure yet</option>
              {PLANS.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
            </Field>
            <Field id="inq-request" label="What do you need?" as="textarea" required help="Up to 1,000 characters." error={errors.request?.message} shakeKey={submitCount} className="md:col-span-2" {...register('request')} />

            <div className="md:col-span-2">
              <label htmlFor="inq-consent" className="flex min-h-11 cursor-pointer items-start gap-3 py-1 text-sm text-text">
                <input
                  id="inq-consent"
                  type="checkbox"
                  aria-invalid={errors.consent ? true : undefined}
                  aria-describedby={errors.consent ? 'inq-consent-error' : undefined}
                  className="mt-0.5 size-5 shrink-0 accent-dark-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
                  {...register('consent')}
                />
                <span>{FORM_COPY.consent} <span className="text-text-2">(required)</span></span>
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

            <div className="md:col-span-2">
              {banner && (
                <p id="demo-banner" role="alert" className="a-fade mb-4 rounded-control border border-danger/30 bg-danger-bg px-4 py-3 text-sm text-danger">
                  {banner}
                </p>
              )}
              <Button type="submit" loading={sending} className={cx('w-full justify-center md:w-auto')}>
                {sending ? FORM_COPY.sending : banner ? FORM_COPY.retry : FORM_COPY.submit}
              </Button>
              <p role="status" className="sr-only">{sending ? 'Sending your request' : ''}</p>
            </div>
          </form>
        )}
      </div>
    </section>
  )
}
