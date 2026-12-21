import { FREE_DEMOS } from '@pulse/shared/siteCopy/freeDemos.js'
import { cx } from '../../../lib/cx.js'

// The appointment request a demo booking ends with, drawn the way a lead looks in the dashboard.
// It is only shown: nothing is booked, sent or saved, and it is gone when the page reloads. During a
// voice call the same card shows the request filling in (`draft`), since the voice can't read back a
// name or number it never recorded.
const C = FREE_DEMOS.card

export function BookingCard({ booking, draft = false, className }) {
  const rows = [
    [C.service, booking.service ?? C.empty],
    [C.time, booking.time ?? C.empty],
    [C.name, booking.name ?? C.empty],
    [C.contact, booking.contact ?? C.empty],
    [C.status, draft ? C.filling : C.waiting],
  ]
  return (
    <figure aria-label={`${C.title} (${C.tag.toLowerCase()})`} className={cx('agent-in w-full max-w-[17rem] rounded-[14px] border-[0.5px] border-line-3 bg-page p-3.5 text-left text-[13px] shadow-[0_8px_24px_-16px_rgb(20_19_66/0.35)]', className)}>
      <figcaption className="flex items-center justify-between gap-2 font-semibold text-text-strong">
        <span>🗓 {C.title}</span>
        <span className="rounded-pill bg-due-bg px-2 py-0.5 text-[11px] font-semibold text-due-ink">{C.tag}</span>
      </figcaption>
      <dl className="mt-2.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-text-2">{label}</dt>
            <dd className="break-words text-text">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2.5 border-t-[0.5px] border-line-3 pt-2 text-center text-[11px] text-text-2">{C.note}</p>
    </figure>
  )
}
