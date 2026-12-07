import { Suspense, lazy, useCallback, useId, useRef, useState } from 'react'
import { cx } from '../../lib/cx.js'

// The Deskavo assistant's round button, bottom right on Deskavo's public pages (landing, pricing,
// solutions; not the demo pages or the signed-in app). The panel's code loads on the first open,
// so the button adds almost nothing to the page. Closing returns focus to the button.

const AssistantPanel = lazy(() => import('./AssistantPanel.jsx'))

export function SiteAssistant() {
  const [open, setOpen] = useState(false)
  const button = useRef(null)
  const panelId = useId()

  const close = useCallback(() => {
    setOpen(false)
    button.current?.focus()
  }, [])

  return (
    <>
      {open && (
        <Suspense fallback={null}>
          <AssistantPanel id={panelId} onClose={close} />
        </Suspense>
      )}
      <button
        ref={button}
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={open ? 'Close the Deskavo assistant' : 'Chat with the Deskavo assistant'}
        className={cx(
          'a-colors fixed right-4 bottom-4 z-40 grid size-14 place-items-center rounded-pill bg-dark-1 text-white shadow-[0_12px_30px_-10px_rgb(16_17_18/0.6)] hover:bg-dark-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue sm:right-6 sm:bottom-6',
          open && 'max-sm:hidden',
        )}
      >
        <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {open ? <path d="M6 9l6 6 6-6" /> : <path d="M4 5h16v11H9l-5 4V5z" />}
        </svg>
      </button>
    </>
  )
}
