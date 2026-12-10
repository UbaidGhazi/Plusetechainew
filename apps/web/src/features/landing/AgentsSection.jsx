import { useEffect, useRef, useState } from 'react'
import { planByCode } from '@pulse/shared'
import { buttonClasses } from '../../components/ui/buttonStyles.js'
import { cx } from '../../lib/cx.js'
import { AGENT_ACTIONS, AGENTS, AGENTS_INTRO } from './content.js'
import { AgentScene } from './AgentScenes.jsx'
import { PlanStatus } from './PlanStatus.jsx'
import { SampleBadge } from './SampleLabel.jsx'

// The section after the hero: a still list of the eight assistants on the left (30% from 1024 px)
// and one panel per assistant on the right that scrolls past it. The list follows the panel in
// view and jumps to a panel when clicked. Each panel shows a layered app scene of that assistant's
// work playing on a loop (AgentScenes.jsx). The scenes are decoration (aria-hidden): the panel's
// heading and text say the same thing in words.

// Backgrounds behind the scenes: soft colour by default, a few plainer ones for variety.
const SCENE_BG = {
  content_studio: 'agent-bg-dots',
  review_reply_desk: 'agent-bg-plain',
  booking_assist: 'agent-bg-dots',
  website_lead_desk: 'agent-bg-grid',
}

export function AgentsSection() {
  const [active, setActive] = useState(AGENTS[0].code)
  const tabs = useRef(null)
  // Which way the phone tab bar can still scroll: shown as a fade and an arrow on that edge.
  const [more, setMore] = useState({ left: false, right: false })
  const measure = () => {
    const s = tabs.current
    if (!s) return
    setMore({ left: s.scrollLeft > 4, right: s.scrollLeft + s.clientWidth < s.scrollWidth - 4 })
  }
  const nudge = (dir) => tabs.current?.scrollBy?.({ left: dir * tabs.current.clientWidth * 0.6, behavior: 'smooth' })

  useEffect(() => {
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  // Phones and tablets: keep the active tab in view in the sliding tab bar (sideways only).
  useEffect(() => {
    const strip = tabs.current
    const tab = strip?.querySelector('[aria-current="true"]')
    if (!tab || !strip.scrollTo) return
    strip.scrollTo({ left: tab.offsetLeft - strip.clientWidth / 2 + tab.offsetWidth / 2, behavior: 'smooth' })
  }, [active])

  useEffect(() => {
    if (!('IntersectionObserver' in window)) return
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && setActive(e.target.dataset.agent)),
      { rootMargin: '-45% 0px -50% 0px' },
    )
    document.querySelectorAll('[data-agent]').forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [])

  return (
    <section id="agents" aria-labelledby="agents-title" className="scroll-mt-16 bg-soft">
      <div className="mx-auto max-w-7xl border-x-[0.5px] border-line-2">
        <header className="border-b-[0.5px] border-line-2 px-4 pt-12 pb-10 md:px-12 md:pt-24 md:pb-20">
          <span className="inline-block rounded-control bg-blue-tint px-2.5 py-1 text-sm font-medium text-blue-ink">{AGENTS_INTRO.tag}</span>
          <h2 id="agents-title" className="mt-5 max-w-4xl text-[1.75rem] leading-[1.15] font-semibold tracking-[-0.03em] text-balance md:mt-6 md:text-[2.75rem] md:leading-[1.1]">
            {AGENTS_INTRO.headline}
          </h2>
          <p className="mt-3 max-w-3xl text-base leading-[1.55] text-text-2 md:mt-4 md:text-xl">{AGENTS_INTRO.sub}</p>
        </header>

        {/* Phones and tablets: a tab bar that stays under the site bar and follows the panel in view. */}
        <nav aria-label="Assistant tabs" className="sticky top-14 z-20 px-3 py-2.5 lg:hidden">
          <div className="relative overflow-hidden rounded-[12px] border-[0.5px] border-line-3 bg-page/85 shadow-[0_10px_30px_-18px_rgb(16_17_18/0.35)] backdrop-blur-md">
          <ul
            ref={tabs}
            onScroll={measure}
            className="flex overflow-x-auto p-1 [scrollbar-width:none]"
          >
            {AGENTS.map((a, i) => (
              <li key={a.code} className="flex shrink-0 items-center">
                {i > 0 && <span aria-hidden="true" className="h-4 w-[0.5px] bg-line-4" />}
                <a
                  href={`#agent-${a.code}`}
                  aria-current={active === a.code ? 'true' : undefined}
                  className={cx(
                    'a-colors mx-0.5 flex min-h-10 items-center gap-1.5 rounded-[8px] border-[0.5px] px-3 text-sm whitespace-nowrap focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue',
                    active === a.code ? 'border-line-3 bg-soft-2 font-medium text-text-strong' : 'border-transparent text-text-2',
                  )}
                >
                  <span aria-hidden="true" className={cx('size-1.5 rounded-pill bg-blue transition-opacity duration-300', active === a.code ? 'opacity-100' : 'opacity-0')} />
                  {planByCode(a.code).name}
                </a>
              </li>
            ))}
          </ul>
          {/* Scroll cues (website review): a fade and an arrow on each edge that has more tabs. */}
          <TabArrow side="left" show={more.left} onClick={() => nudge(-1)} />
          <TabArrow side="right" show={more.right} onClick={() => nudge(1)} />
          </div>
        </nav>

        <div className="lg:flex">
          <nav aria-label="Assistants" className="hidden shrink-0 border-r-[0.5px] border-line-2 lg:block lg:w-[30%]">
            <ul className="sticky top-24 py-16">
              {AGENTS.map((a) => (
                <li key={a.code}>
                  <a
                    href={`#agent-${a.code}`}
                    aria-current={active === a.code ? 'true' : undefined}
                    className={cx(
                      'a-colors relative flex min-h-11 items-center px-12 text-lg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue',
                      active === a.code ? 'font-medium text-text-strong' : 'text-text-2 hover:text-text',
                    )}
                  >
                    <span aria-hidden="true" className={cx('absolute top-2 bottom-2 left-0 w-0.5 bg-blue transition-opacity duration-300', active === a.code ? 'opacity-100' : 'opacity-0')} />
                    {planByCode(a.code).name}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <div className="min-w-0 flex-1">
            {AGENTS.map((a) => (
              <AgentPanel key={a.code} agent={a} />
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

function TabArrow({ side, show, onClick }) {
  const left = side === 'left'
  return (
    <div
      className={cx(
        'pointer-events-none absolute inset-y-0 flex w-14 items-center transition-opacity duration-200 motion-reduce:transition-none',
        left ? 'left-0 justify-start bg-linear-to-r from-page from-40% to-transparent pl-1' : 'right-0 justify-end bg-linear-to-l from-page from-40% to-transparent pr-1',
        show ? 'opacity-100' : 'opacity-0',
      )}
    >
      {/* Mouse and touch only: keyboard users move through the tabs with Tab, which scrolls them. */}
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        onClick={onClick}
        className={cx('grid size-9 place-items-center rounded-pill border-[0.5px] border-line-3 bg-page text-text-strong shadow-[0_2px_6px_rgb(16_17_18/0.12)]', show && 'pointer-events-auto')}
      >
        <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d={left ? 'M10 3.5 5.5 8l4.5 4.5' : 'M6 3.5 10.5 8 6 12.5'} />
        </svg>
      </button>
    </div>
  )
}

function AgentPanel({ agent }) {
  const plan = planByCode(agent.code)
  return (
    <article id={`agent-${agent.code}`} data-agent={agent.code} aria-labelledby={`agent-${agent.code}-title`} className="scroll-mt-32 border-b-[0.5px] border-line-2 last:border-b-0 lg:scroll-mt-16">
      <div className="px-4 pt-10 pb-8 md:px-12 md:pt-14 md:pb-10">
        <p className="mb-3 font-mono text-xs tracking-wide text-text-2 uppercase lg:hidden">{plan.name}</p>
        <h3 id={`agent-${agent.code}-title`} className="max-w-xl text-[1.375rem] leading-snug font-medium tracking-[-0.02em] text-balance md:text-[1.75rem]">
          {agent.lead}
        </h3>
        <p className="mt-2 max-w-xl text-base leading-[1.55] text-text-2 md:mt-3 md:text-lg">{agent.text}</p>
        <p className="mt-3 text-sm leading-[1.5] text-text-2 md:text-base">
          <span className="sr-only">{plan.name}. </span>
          Monthly allowance: {plan.limitsText}.
        </p>
        <PlanStatus plan={plan} className="mt-4" />
        <div className="mt-5 flex flex-wrap gap-2">
          {plan.comingSoon ? (
            <a href={`/subscriptions?package=${plan.code}#demo`} aria-label={`${AGENT_ACTIONS.demo} of ${plan.name}`} className={buttonClasses()}>
              {AGENT_ACTIONS.demo}
            </a>
          ) : (
            <a href={`/signup?plan=${plan.code}`} aria-label={`${AGENT_ACTIONS.choose}: ${plan.name}`} className={buttonClasses()}>
              {AGENT_ACTIONS.choose}
            </a>
          )}
          <a href={`/pricing#plan-${plan.code}`} aria-label={`${AGENT_ACTIONS.view}: ${plan.name}`} className={buttonClasses({ variant: 'secondary' })}>
            {AGENT_ACTIONS.view}
          </a>
        </div>
      </div>
      <div className="relative">
        <SampleBadge className="absolute top-3 right-3 z-10" />
        <div aria-hidden="true" className={cx(SCENE_BG[agent.code] || 'agent-glass-bg', 'relative overflow-hidden border-t-[0.5px] border-line-2 px-4 py-8 md:px-10 md:py-14')}>
          <AgentScene code={agent.code} />
        </div>
      </div>
    </article>
  )
}
