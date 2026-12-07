import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Skeleton } from '../../components/ui/Skeleton.jsx'
import { DEMO_CTA } from './content.js'

// The form (React Hook Form + Zod) loads only when someone is about to open it, which keeps the
// landing page's main bundle small (spec 14: LCP under 2.5 s on mobile).
const loadForm = () => import('./InquiryForm.jsx')
const InquiryForm = lazy(() => loadForm().then((m) => ({ default: m.InquiryForm })))

function FormPlaceholder() {
  return (
    <div aria-busy="true" className="space-y-4">
      <Dialog.Title className="sr-only">Request a demo</Dialog.Title>
      <Dialog.Description className="sr-only">Loading the demo request form</Dialog.Description>
      <Skeleton className="h-8 w-1/2" />
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  )
}

const wantsForm = () => window.location.hash === '#demo'

/**
 * Dark call to action at the end of the landing page. The round arrow opens the demo request
 * form in a glass dialog over a light, faded page. Any link to #demo (navbar, footer, a plan on
 * /pricing with ?package=) opens it too; closing it clears the #demo from the address so the
 * same links work again.
 */
export function DemoCta() {
  // Closed on first render (the page is prerendered); a #demo already in the address opens it.
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const onHash = () => wantsForm() && setOpen(true)
    onHash()
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const change = useCallback((next) => {
    setOpen(next)
    if (!next && window.location.hash === '#demo') {
      window.history.replaceState(window.history.state, '', window.location.pathname)
    }
  }, [])

  return (
    <section id="demo" aria-labelledby="demo-cta-title" className="cta-dark scroll-mt-16 px-4 py-20 text-center md:py-32">
      <h2 id="demo-cta-title" className="mx-auto max-w-5xl text-[2.6rem] leading-[1.05] font-extralight tracking-[-0.03em] text-white sm:text-6xl md:text-7xl lg:text-8xl">
        <span className="block">{DEMO_CTA.lead}</span>
        <span className="cta-rule mt-1 inline-block text-white/55">{DEMO_CTA.soft}</span>
      </h2>

      <Dialog.Root open={open} onOpenChange={change}>
        <Dialog.Trigger
          onPointerEnter={loadForm}
          onFocus={loadForm}
          className="cta-orb mx-auto mt-12 grid size-24 place-items-center rounded-pill text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white md:mt-16 md:size-28"
        >
          <span className="sr-only">{DEMO_CTA.open}</span>
          <svg aria-hidden="true" viewBox="0 0 24 24" className="cta-orb-arrow size-6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M7 17 17 7M9 7h8v8" />
          </svg>
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="demo-overlay a-fade fixed inset-0 z-50" />
          <Dialog.Content
            className="demo-glass a-dialog fixed inset-x-3 top-3 bottom-3 z-50 mx-auto flex max-w-2xl flex-col overflow-hidden rounded-[22px] sm:inset-x-6 sm:top-[5vh] sm:bottom-auto sm:max-h-[90dvh]"
          >
            <div className="overflow-x-hidden overflow-y-auto overscroll-contain p-5 sm:p-8 md:p-10">
              <Suspense fallback={<FormPlaceholder />}>
                <InquiryForm Heading={Dialog.Title} Description={Dialog.Description} />
              </Suspense>
            </div>
            <Dialog.Close className="demo-close absolute top-3 right-3 grid size-11 place-items-center rounded-pill text-text focus-visible:outline-2 focus-visible:outline-blue sm:top-4 sm:right-4">
              <span className="sr-only">Close the form</span>
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <p className="mx-auto mt-12 max-w-2xl text-base leading-relaxed font-light text-white/70 md:mt-16 md:text-xl">{DEMO_CTA.text}</p>
    </section>
  )
}
