import { useEffect, useRef } from 'react'
import { cx } from '../../lib/cx.js'

const CONTROL =
  'a-colors w-full rounded-control border border-input-line bg-page px-3 text-base text-text ' +
  // :focus, not :focus-visible: Chromium does not match :focus-visible on date and time inputs, so
  // they showed no ring. Text fields show focus on click either way.
  'focus:outline-2 focus:outline-offset-1 focus:outline-blue ' +
  'disabled:cursor-not-allowed disabled:bg-soft-2 aria-invalid:border-danger'

/**
 * Label, optional help text and inline error, wired up for screen readers.
 * as: 'input' | 'textarea' | 'select'. Pass `shakeKey` (e.g. a submit count) to shake again
 * on a repeated failed submit with the same error text.
 */
export function Field({ id, label, help, error, as = 'input', shakeKey, className, children, ref, ...props }) {
  const controlRef = useRef(null)
  // Keep our own ref (for the shake) and pass the element on to the caller, e.g. React Hook Form.
  const setRef = (el) => {
    controlRef.current = el
    if (typeof ref === 'function') ref(el)
    else if (ref) ref.current = el
  }
  const helpId = help ? `${id}-help` : null
  const errorId = error ? `${id}-error` : null

  // Shake once when an error appears (or the same error is submitted again).
  useEffect(() => {
    const el = controlRef.current
    if (!error || !el) return
    el.classList.remove('a-error')
    void el.offsetWidth // restart the animation
    el.classList.add('a-error')
  }, [error, shakeKey])

  const Control = as
  const controlProps = {
    id,
    ref: setRef,
    ...props,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': cx(helpId, errorId) || undefined,
    onAnimationEnd: (e) => {
      e.currentTarget.classList.remove('a-error')
      props.onAnimationEnd?.(e)
    },
    className: cx(CONTROL, as === 'textarea' ? 'min-h-24 py-2' : 'h-11'),
  }

  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-text">
        {label}
        {props.required && <span className="text-text-2"> (required)</span>}
      </label>
      {as === 'select' ? <Control {...controlProps}>{children}</Control> : <Control {...controlProps} />}
      {help && (
        <p id={helpId} className="mt-1 text-sm text-text-2">
          {help}
        </p>
      )}
      {error && (
        <p id={errorId} className="mt-1 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  )
}
