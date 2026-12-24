import { usePageMeta } from '../lib/seo.js'
import { InquiryForm } from '../features/landing/InquiryForm.jsx'
import { COMPLAINT_PAGE, DEMO_PAGE } from '../features/landing/content.js'

// /demo: the demo request form on its own page (website review, 16 Dec 2026), with what happens
// after sending it. Every "Request a demo" button links here; /demo?package=<code> picks the plan.
// The old /subscriptions#demo links forward here (Subscriptions.jsx).
// complaint: the same page as /complaint, for customers when something went wrong (24 Dec 2026).
export default function DemoRequest({ complaint = false }) {
  const page = complaint ? COMPLAINT_PAGE : DEMO_PAGE
  usePageMeta(complaint ? '/complaint' : '/demo')
  return (
    <section aria-labelledby="demo-page-title" className="demo-page relative overflow-hidden">
      <div className="relative mx-auto grid max-w-7xl gap-10 px-4 pt-14 pb-20 md:px-8 md:pt-20 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-16 lg:pb-28">
        <div className="lg:pt-6">
          <span className="inline-block rounded-control bg-blue-tint px-2.5 py-1 text-sm font-medium text-blue-ink">{page.tag}</span>
          <h1 id="demo-page-title" className="mt-5 text-[2.1rem] leading-[1.08] font-semibold tracking-[-0.035em] text-balance text-navy md:text-5xl">
            {page.title}
          </h1>
          <ol className="mt-10 space-y-6">
            {page.steps.map((s, i) => (
              <li key={s.title} className="flex gap-4">
                <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-pill bg-navy text-sm font-semibold text-white">{i + 1}</span>
                <div>
                  <h2 className="font-semibold text-text-strong">{s.title}</h2>
                  <p className="mt-1 text-[0.9375rem] leading-[1.55] text-text-2">{s.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <div className="demo-glass rounded-[22px] p-5 sm:p-8 md:p-10">
          <InquiryForm autoFocus={false} complaint={complaint} />
        </div>
      </div>
    </section>
  )
}
