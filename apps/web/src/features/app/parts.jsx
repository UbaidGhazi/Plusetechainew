import { useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { AGENT_STATE_LABELS, CHANGE_REQUEST_KIND_LABELS, CHANGE_REQUEST_STATUS_LABELS } from '@pulse/shared'
import { Button, ErrorState, Skeleton } from '../../components/ui/index.js'
import { errorMessage, fieldErrorsOf } from './errors.js'
import { cx } from '../../lib/cx.js'
import { formatDateTime } from '../leads/labels.js'

// Small pieces shared by the business dashboard screens.

/** Loading skeleton, error with retry, or the content. */
export function QueryState({ query, label, children, skeleton = 'h-48' }) {
  if (query.isPending) {
    return (
      <div role="status" aria-busy="true" aria-label={`Loading ${label}`} className="grid gap-4 lg:grid-cols-2">
        <Skeleton className={skeleton} />
        <Skeleton className={skeleton} />
      </div>
    )
  }
  if (query.isError) {
    return <ErrorState title={`We could not load ${label}`} message="Check your connection and try again." action={{ label: 'Try again', onClick: () => query.refetch() }} />
  }
  return children(query.data)
}

const STATE_CLASSES = {
  on: 'bg-mint text-booked-ink',
  fallback: 'bg-due-bg text-due-ink',
  off: 'bg-soft-2 text-text-2',
  manual: 'bg-blue-tint text-blue-ink',
}

/** An agent or channel state, in words (never colour alone). */
export function StateChip({ label, state }) {
  return (
    <span className={cx('inline-flex rounded-pill px-2.5 py-1 text-xs font-medium', STATE_CLASSES[state])}>
      {label ? `${label}: ` : ''}
      {AGENT_STATE_LABELS[state] ?? state}
    </span>
  )
}

/** A card on a dashboard screen. icon: an <IconTile> before the title. */
export function Card({ title, icon, children, className, actions }) {
  return (
    <section className={cx('dash-card min-w-0 p-5', className)}>
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-3">
            {icon}
            {title && <h2 className="font-display text-base font-bold text-text-strong">{title}</h2>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  )
}

const REQUEST_CLASSES = {
  pending: 'bg-due-bg text-due-ink',
  approved: 'bg-mint text-booked-ink',
  rejected: 'bg-danger-bg text-danger',
  withdrawn: 'bg-soft-2 text-text-2',
}

/** Requests sent to Deskavo, newest first. */
export function RequestList({ requests, empty = 'No requests yet.', describe = () => null }) {
  if (!requests.length) return <p className="text-sm text-text-2">{empty}</p>
  return (
    <ul className="divide-y divide-line-1">
      {requests.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-text">{CHANGE_REQUEST_KIND_LABELS[r.kind]}</p>
            <p className="text-xs text-text-2">
              {describe(r) ? `${describe(r)} · ` : ''}
              Sent {formatDateTime(r.createdAt)}
              {r.requestedBy ? ` by ${r.requestedBy}` : ''}
            </p>
          </div>
          <span className={cx('rounded-pill px-2.5 py-1 text-xs font-medium', REQUEST_CLASSES[r.status])}>
            {CHANGE_REQUEST_STATUS_LABELS[r.status]}
          </span>
        </li>
      ))}
    </ul>
  )
}

/**
 * A button that opens a small form in a dialog. onSubmit(formData) may throw; the dialog stays
 * open and shows the message. Radix traps focus, closes on Escape and returns focus.
 */
export function FormDialog({ trigger, triggerVariant = 'secondary', title, description, submitLabel, onSubmit, children }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(null)

  async function submit(e) {
    e.preventDefault()
    setBusy(true)
    setProblem(null)
    try {
      await onSubmit(new FormData(e.currentTarget))
      setOpen(false)
    } catch (err) {
      setProblem(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (busy) return
        setOpen(next)
        if (next) setProblem(null)
      }}
    >
      <Dialog.Trigger asChild>
        <Button variant={triggerVariant}>{trigger}</Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="a-fade fixed inset-0 z-40 bg-dark-1/40" />
        <Dialog.Content
          {...(description ? {} : { 'aria-describedby': undefined })}
          className="a-dialog fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-card border border-line-2 bg-page p-6 shadow-xl focus:outline-none"
        >
          <Dialog.Title className="font-display text-lg font-semibold text-text-strong">{title}</Dialog.Title>
          {description && <Dialog.Description className="mt-2 text-sm text-text-2">{description}</Dialog.Description>}
          <form noValidate onSubmit={submit} className="mt-4 space-y-4">
            {problem && (
              <p role="alert" className="rounded-control bg-danger-bg px-3 py-2 text-sm text-danger">
                {Object.values(fieldErrorsOf(problem))[0] ?? errorMessage(problem, 'That did not work. Try again.')}
              </p>
            )}
            {typeof children === 'function' ? children(fieldErrorsOf(problem)) : children}
            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <Dialog.Close asChild>
                <Button variant="secondary" disabled={busy}>
                  Cancel
                </Button>
              </Dialog.Close>
              <Button type="submit" loading={busy}>
                {submitLabel}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
