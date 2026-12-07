import { useEffect, useId, useRef, useState } from 'react'
import { chatContactSchema, fieldErrors } from '@pulse/shared'

// The chat's contact form (spec 10), as in the real widget, but nothing is sent: on submit the
// details become a lead in the demo's lead tracker. Same validation as the widget.

const INPUT =
  'a-colors w-full rounded-control border border-input-line bg-page px-3 text-base text-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue aria-invalid:border-danger'

function Input({ id, label, error, as = 'input', inputRef, ...props }) {
  const Control = as
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-text">
        {label}
      </label>
      <Control
        id={id}
        ref={inputRef}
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

export function DemoContactForm({ businessName, intro, initialRequest = '', onSubmit, onBack, reference }) {
  const id = useId()
  const [values, setValues] = useState({ name: '', email: '', phone: '', request: initialRequest, consent: false })
  const [errors, setErrors] = useState({})
  const first = useRef(null)
  const done = useRef(null)

  useEffect(() => {
    if (reference) done.current?.focus()
    else first.current?.focus()
  }, [reference])

  const set = (name) => (e) => setValues((v) => ({ ...v, [name]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))

  function submit(e) {
    e.preventDefault()
    const parsed = chatContactSchema.safeParse(values)
    if (!parsed.success) {
      const fields = fieldErrors(parsed.error)
      setErrors(Object.fromEntries(Object.entries(fields).map(([k, m]) => [k, m[0]])))
      document.getElementById(`${id}-${Object.keys(fields)[0]}`)?.focus()
      return
    }
    setErrors({})
    onSubmit(parsed.data)
  }

  if (reference) {
    return (
      <div ref={done} tabIndex={-1} role="status" className="a-fade space-y-2 p-4 focus:outline-none">
        <p className="font-medium text-text-strong">Thanks, we have your details.</p>
        <p className="text-sm text-text-2">
          A person from {businessName} will follow up. Your reference is <span className="font-mono font-medium text-text">{reference}</span>.
        </p>
      </div>
    )
  }

  return (
    <form noValidate onSubmit={submit} className="a-fade space-y-3 p-4" aria-labelledby={`${id}-title`}>
      <div>
        <h3 id={`${id}-title`} className="text-base font-semibold text-text-strong">
          Leave your details
        </h3>
        <p className="mt-1 text-sm text-text-2">{intro}</p>
      </div>
      <Input id={`${id}-name`} label="Name" autoComplete="off" value={values.name} onChange={set('name')} error={errors.name} inputRef={first} />
      <Input id={`${id}-email`} label="Email" type="email" autoComplete="off" value={values.email} onChange={set('email')} error={errors.email} />
      <Input id={`${id}-phone`} label="Phone" type="tel" autoComplete="off" value={values.phone} onChange={set('phone')} error={errors.phone} />
      <p className="-mt-1 text-xs text-text-2">Email or phone, whichever you prefer. Use made-up details: this is a demo.</p>
      <Input id={`${id}-request`} as="textarea" label="How can we help?" value={values.request} onChange={set('request')} error={errors.request} />
      <div>
        <label className="flex min-h-11 items-start gap-2 text-sm text-text">
          <input
            id={`${id}-consent`}
            type="checkbox"
            className="mt-0.5 size-4 accent-blue"
            checked={values.consent}
            onChange={set('consent')}
            aria-invalid={errors.consent ? true : undefined}
            aria-describedby={errors.consent ? `${id}-consent-error` : undefined}
          />
          {businessName} may contact me about this request.
        </label>
        {errors.consent && (
          <p id={`${id}-consent-error`} className="mt-1 text-sm text-danger">
            {errors.consent}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          className="a-colors h-11 rounded-control bg-dark-2 px-4 text-sm font-medium text-white hover:bg-dark-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
        >
          Send details
        </button>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="a-colors h-11 rounded-control border border-line-3 bg-page px-4 text-sm font-medium text-text hover:bg-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
          >
            Back to chat
          </button>
        )}
      </div>
    </form>
  )
}
