import { useEffect, useRef, useState } from 'react'
import { chatContactSchema, fieldErrors } from '@pulse/shared'
import { sendContact } from './api.js'

// Contact form inside the panel (spec 10): shown for a handoff, after the 10th reply, at the
// monthly cap and when the service fails. Plain wording; no error codes; no shake on failure.

const INPUT =
  'a-colors w-full rounded-control border border-input-line bg-page px-3 text-base text-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue aria-invalid:border-danger'

function Input({ id, label, error, as = 'input', ...props }) {
  const Control = as
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-text">
        {label}
      </label>
      <Control
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={`${INPUT} ${as === 'textarea' ? 'min-h-20 py-2' : 'h-11'}`}
        {...props}
      />
      {error && (
        <p id={`${id}-error`} className="mt-1 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

export function ContactForm({ siteKey, businessName, intro, initialRequest = '', onBack, focusKey }) {
  const [values, setValues] = useState({ name: '', email: '', phone: '', request: initialRequest, consent: false })
  const [errors, setErrors] = useState({})
  const [state, setState] = useState('idle') // idle | sending | sent | failed
  const [reference, setReference] = useState(null)
  const [idempotencyKey] = useState(() => crypto.randomUUID())
  const firstField = useRef(null)
  const doneRef = useRef(null)

  useEffect(() => {
    firstField.current?.focus()
  }, [focusKey])
  useEffect(() => {
    if (state === 'sent') doneRef.current?.focus()
  }, [state])

  const set = (name) => (e) => setValues((v) => ({ ...v, [name]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))

  async function submit(e) {
    e.preventDefault()
    const parsed = chatContactSchema.safeParse(values)
    if (!parsed.success) {
      const fields = fieldErrors(parsed.error)
      setErrors(Object.fromEntries(Object.entries(fields).map(([k, m]) => [k, m[0]])))
      document.getElementById(`contact-${Object.keys(fields)[0]}`)?.focus()
      return
    }
    setErrors({})
    setState('sending')
    const result = await sendContact({ siteKey, idempotencyKey, values: parsed.data })
    if (result.reference) {
      setReference(result.reference)
      setState('sent')
    } else if (result.fieldErrors) {
      setErrors(Object.fromEntries(Object.entries(result.fieldErrors).map(([k, m]) => [k, m[0]])))
      setState('idle')
    } else {
      setState('failed')
    }
  }

  if (state === 'sent') {
    return (
      <div ref={doneRef} tabIndex={-1} role="status" className="a-fade space-y-2 p-4 focus:outline-none">
        <p className="font-medium text-text-strong">Thanks, we have your details.</p>
        <p className="text-sm text-text-2">
          A person from {businessName} will follow up. Your reference is <span className="font-mono font-medium text-text">{reference}</span>.
        </p>
      </div>
    )
  }

  return (
    <form noValidate onSubmit={submit} className="a-fade space-y-3 p-4" aria-labelledby="contact-title">
      <div>
        <h2 id="contact-title" className="text-base font-semibold text-text-strong">
          Leave your details
        </h2>
        <p className="mt-1 text-sm text-text-2">{intro}</p>
      </div>
      {state === 'failed' && (
        <p role="alert" className="rounded-control bg-danger-bg px-3 py-2 text-sm text-danger">
          We could not send your details just now. Please try again in a moment.
        </p>
      )}
      <Input id="contact-name" label="Name" autoComplete="name" value={values.name} onChange={set('name')} error={errors.name} ref={firstField} />
      <Input id="contact-email" label="Email" type="email" autoComplete="email" value={values.email} onChange={set('email')} error={errors.email} />
      <Input id="contact-phone" label="Phone" type="tel" autoComplete="tel" value={values.phone} onChange={set('phone')} error={errors.phone} />
      <p className="-mt-1 text-xs text-text-2">Email or phone, whichever you prefer.</p>
      <Input id="contact-request" as="textarea" label="How can we help?" value={values.request} onChange={set('request')} error={errors.request} />
      <div>
        <label className="flex items-start gap-2 text-sm text-text">
          <input
            id="contact-consent"
            type="checkbox"
            className="mt-0.5 size-4 accent-blue"
            checked={values.consent}
            onChange={set('consent')}
            aria-invalid={errors.consent ? true : undefined}
            aria-describedby={errors.consent ? 'contact-consent-error' : undefined}
          />
          {businessName} may contact me about this request.
        </label>
        {errors.consent && (
          <p id="contact-consent-error" className="mt-1 text-sm text-danger">
            {errors.consent}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2 pt-1">
        <button
          type="submit"
          disabled={state === 'sending'}
          className="a-colors inline-flex h-11 items-center rounded-control bg-dark-2 px-4 text-sm font-medium text-white hover:bg-dark-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue disabled:opacity-50"
        >
          {state === 'sending' ? 'Sending…' : 'Send details'}
        </button>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="a-colors inline-flex h-11 items-center rounded-control border border-line-2 bg-page px-4 text-sm font-medium text-text hover:bg-soft-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
          >
            Back to chat
          </button>
        )}
      </div>
    </form>
  )
}
