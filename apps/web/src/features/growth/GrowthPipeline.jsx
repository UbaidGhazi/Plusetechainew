import { useRef } from 'react'
import Sunrise from '~icons/lucide/sunrise'
import ListPlus from '~icons/lucide/list-plus'
import CalendarCheck from '~icons/lucide/calendar-check'
import { cx } from '../../lib/cx.js'
import { useLoop } from '../landing/useLoop.js'

// /growthos hero: one example inquiry as a workflow straight on the sky: trigger, two IF branches with
// an action each, then the booking. Decoration with sample data; the two columns are exact halves,
// so the dashed lines always meet the middle of the cards.
// It plays by itself while on screen: the inquiry, the two IFs, their actions, the accepted quote, then
// the booking, and again. Every part keeps its place, so nothing on the page moves. With Reduce Motion
// the finished workflow stands still.

function Node({ on, now, tone, Icon, title, tag, children, className }) {
  return (
    <div className={cx('pipe-node relative rounded-[12px] border bg-page shadow-[0_10px_24px_-14px_rgb(20_19_66/0.35)]', `pipe-${tone}`, 'pipe-pop', on && 'pipe-on', now && 'pipe-now', className)}>
      <div className="pipe-head flex items-center gap-2 rounded-t-[11px] px-3 py-2.5 sm:px-4">
        <Icon className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{title}</span>
        <span className="pipe-tag rounded-[7px] border px-1.5 py-0.5 text-[11px] font-medium max-sm:hidden">{tag}</span>
      </div>
      <p className="px-3 py-3.5 text-[13px] leading-[1.4] font-medium text-text-strong sm:px-4 sm:text-sm">{children}</p>
    </div>
  )
}

function If({ on, children }) {
  return (
    <span className={cx('pipe-if pipe-pop pipe-late relative inline-flex max-w-full items-center gap-2 rounded-[8px] border bg-page p-0.5 pr-2.5 text-[12px] font-medium sm:text-[13px]', on && 'pipe-on')}>
      <span className="pipe-if-mark rounded-[6px] px-1.5 py-1 text-[11px] font-semibold text-white">IF</span>
      {children}
    </span>
  )
}

/** A short vertical dashed line; dot marks where it leaves or enters a card. */
function Line({ on, late, className = 'h-5', dot }) {
  return (
    <span className={cx('pipe-down relative mx-auto block w-0 border-l-[1.5px] border-dashed border-navy/70', late && 'pipe-late', on && 'pipe-on', className)}>
      {dot && <span className={cx('absolute -left-[4.75px] size-2 rounded-pill bg-navy', dot === 'top' ? '-top-1' : '-bottom-1')} />}
    </span>
  )
}

/** The dashed line across, between the two columns; it opens from the middle, or closes to it. */
function Across({ on, late }) {
  return <span className={cx('pipe-across mx-[25%] block h-0 border-t-[1.5px] border-dashed border-navy/70', late && 'pipe-late', on && 'pipe-on')} />
}

function Branch({ step, when, children }) {
  return (
    <div className="flex flex-col px-1.5 text-center sm:px-2.5">
      <Line on={step >= 1} late className="h-4" />
      <span><If on={step >= 1}>{when}</If></span>
      <Line on={step >= 2} dot="bottom" />
      <div className="flex-1 text-left [&>div]:h-full">{children}</div>
      <Line on={step >= 3} dot="top" />
    </div>
  )
}

export function GrowthPipeline() {
  const ref = useRef(null)
  const { step } = useLoop(ref, 4, 1300)
  return (
    <figure className="m-0">
      <div
        ref={ref}
        aria-hidden="true"
      >
        <Node on now={step === 0} tone="peach" Icon={Sunrise} title="New inquiry" tag="Trigger" className="mx-auto w-[15.5rem] sm:w-[17rem]">
          Kitchen remodel, from local search
        </Node>
        <Line on={step >= 1} dot="top" />
        <Across on={step >= 1} />
        <div className="grid grid-cols-2">
          <Branch step={step} when="Wants a quote">
            <Node on={step >= 2} now={step === 2} tone="blue" Icon={ListPlus} title="Estimator" tag="Action">Reviews the job and calls back</Node>
          </Branch>
          <Branch step={step} when="Has a question">
            <Node on={step >= 2} now={step === 2} tone="lilac" Icon={ListPlus} title="Assistant" tag="Action">Answers from approved FAQs</Node>
          </Branch>
        </div>
        <Across on={step >= 3} late />
        <div className="text-center">
          <Line on={step >= 3} late className="h-4" />
          <If on={step >= 3}>Quote accepted</If>
          <Line on={step >= 4} dot="bottom" />
        </div>
        <Node on={step >= 4} now={step === 4} tone="green" Icon={CalendarCheck} title="Booked" tag="Result" className="mx-auto w-[15.5rem] sm:w-[17rem]">
          Site visit on Thursday, added to the scorecard
        </Node>
      </div>
      <figcaption className="mt-3 text-center text-xs text-text-2">Example workflow with sample data.</figcaption>
    </figure>
  )
}
