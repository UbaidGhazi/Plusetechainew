import { Suspense, lazy, useCallback, useEffect, useId, useRef, useState } from 'react'
import { cx } from '../../lib/cx.js'

// The Deskavo assistant's round button, bottom right on Deskavo's public pages (landing, pricing,
// solutions; not the demo pages or the signed-in app). The panel's code loads on the first open,
// so the button adds almost nothing to the page. Closing returns focus to the button.
// Phones (website review, 09 Dec 2026): 52 px, kept clear of the home bar (safe area), and it slides
// away while the visitor scrolls down so it never sits over text; scrolling up brings it back.

const AssistantPanel = lazy(() => import('./AssistantPanel.jsx'))

export function SiteAssistant() {
  const [open, setOpen] = useState(false)
  const button = useRef(null)
  const panelId = useId()
  const scrollingDown = useScrollingDown()

  const close = useCallback(() => {
    setOpen(false)
    button.current?.focus()
  }, [])

  // Other parts of the page (the FAQ's "Chat with us") open the assistant with this event.
  useEffect(() => {
    const show = () => setOpen(true)
    window.addEventListener('deskavo:open-assistant', show)
    return () => window.removeEventListener('deskavo:open-assistant', show)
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
          'fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 grid size-13 place-items-center rounded-pill bg-navy text-white shadow-[0_12px_30px_-10px_rgb(20_19_66/0.6)] transition-[background-color,translate,opacity] duration-300 hover:bg-violet motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue sm:right-6 sm:bottom-6',
          open && 'max-sm:hidden',
          // Hidden only while scrolling down and never while focused, so keyboard users always see it.
          !open && scrollingDown && 'max-sm:pointer-events-none max-sm:translate-y-20 max-sm:opacity-0 max-sm:focus-visible:translate-y-0 max-sm:focus-visible:opacity-100',
        )}
      >
        <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {open ? <path d="M6 9l6 6 6-6" /> : <path d="M4 5h16v11H9l-5 4V5z" />}
        </svg>
      </button>
    </>
  )
}

/** True while the page is being scrolled down (past the first screen); false after any scroll up. */
function useScrollingDown() {
  const [down, setDown] = useState(false)
  useEffect(() => {
    let last = window.scrollY
    const onScroll = () => {
      const y = window.scrollY
      if (Math.abs(y - last) < 8) return
      setDown(y > last && y > 200)
      last = y
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  return down
}
