import { useLayoutEffect, useRef, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Button } from './Button.jsx'

/**
 * Confirmation for consequential actions (suspend tenant, channel off, routing change).
 * Radix handles focus trap, Escape and returning focus. If onConfirm returns a promise the
 * confirm button shows a spinner and the dialog closes only when it resolves.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  onConfirm,
  children,
}) {
  const [busy, setBusy] = useState(false)

  // The dialog is opened from outside (no Dialog.Trigger), so Radix has nothing to return
  // focus to. Remember what had focus when it opened; a layout effect runs before Radix
  // moves focus into the dialog.
  const returnFocusRef = useRef(null)
  useLayoutEffect(() => {
    if (open) returnFocusRef.current = document.activeElement
  }, [open])

  async function confirm() {
    setBusy(true)
    try {
      await onConfirm?.()
      onOpenChange(false)
    } catch {
      // Keep the dialog open; the caller shows the error (e.g. with a toast).
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <Dialog.Portal>
        <Dialog.Overlay className="a-fade fixed inset-0 z-40 bg-dark-1/40" />
        <Dialog.Content
          {...(description ? {} : { 'aria-describedby': undefined })}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            returnFocusRef.current?.focus?.()
            returnFocusRef.current = null
          }}
          className={
            'fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 ' +
            'rounded-card border border-line-2 bg-page p-6 shadow-xl focus:outline-none ' +
            (open ? 'a-dialog' : 'a-dialog-out')
          }
        >
          <Dialog.Title className="font-display text-lg font-semibold text-text-strong">{title}</Dialog.Title>
          {description ? (
            <Dialog.Description className="mt-2 text-sm text-text-2">{description}</Dialog.Description>
          ) : null}
          {children && <div className="mt-4">{children}</div>}
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Dialog.Close asChild>
              <Button variant="secondary" disabled={busy}>
                {cancelLabel}
              </Button>
            </Dialog.Close>
            <Button variant={variant} loading={busy} onClick={confirm}>
              {confirmLabel}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
