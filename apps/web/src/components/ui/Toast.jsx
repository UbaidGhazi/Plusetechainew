import { useCallback, useEffect, useRef, useState } from 'react'
import { cx } from '../../lib/cx.js'
import { ToastContext } from './useToast.js'

export const TOAST_MS = 5000

const VARIANT = {
  info: 'border-line-2',
  success: 'border-mint-2',
  error: 'border-danger/40',
}
const ICON = {
  info: 'bg-blue',
  success: 'bg-booked-ink',
  error: 'bg-danger',
}

let nextId = 1

/** Toasts sit bottom right (full width on mobile) and are announced to screen readers. */
export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])

  const dismiss = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), [])
  const toast = useCallback((t) => {
    const id = nextId++
    setToasts((list) => [...list, { variant: 'info', ...t, id }])
    return id
  }, [])

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col gap-2 md:right-4 md:left-auto md:w-96"
      >
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} onDismiss={() => dismiss(t.id)} />
        ))}
      </div>
    </ToastContext.Provider>
  )
}

// Stays 5 s, paused while hovered or focused so it can be read.
function ToastItem({ toast, onDismiss }) {
  const [paused, setPaused] = useState(false)
  const remaining = useRef(TOAST_MS)

  useEffect(() => {
    if (paused) return
    const started = Date.now()
    const timer = setTimeout(onDismiss, remaining.current)
    return () => {
      clearTimeout(timer)
      remaining.current -= Date.now() - started
    }
  }, [paused, onDismiss])

  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className={cx(
        'a-drawer pointer-events-auto flex items-start gap-3 rounded-card border bg-page p-4 shadow-lg',
        VARIANT[toast.variant],
      )}
    >
      <span aria-hidden="true" className={cx('mt-1.5 size-2 shrink-0 rounded-pill', ICON[toast.variant])} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-text">{toast.title}</p>
        {toast.description && <p className="mt-0.5 text-sm text-text-2">{toast.description}</p>}
      </div>
      {toast.action && (
        <button
          type="button"
          onClick={() => {
            toast.action.onClick()
            onDismiss()
          }}
          className="a-colors -my-1 min-h-9 shrink-0 rounded-pill px-3 text-sm font-medium text-blue-ink hover:bg-blue-tint focus-visible:outline-2 focus-visible:outline-blue"
        >
          {toast.action.label}
        </button>
      )}
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="a-colors -m-2 inline-flex size-11 shrink-0 items-center justify-center rounded-control text-text-2 hover:bg-soft-2 hover:text-text focus-visible:outline-2 focus-visible:outline-blue"
      >
        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4">
          <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </button>
    </div>
  )
}
