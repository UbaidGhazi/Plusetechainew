import { useEffect, useRef, useState } from 'react'
import { planByCode } from '@pulse/shared'
import { cx } from '../../lib/cx.js'
import { AGENTS, AGENTS_INTRO } from './content.js'
import { AgentScene } from './AgentScenes.jsx'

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
        <header className="border-b-[0.5px] border-line-2 px-4 pt-16 pb-14 md:px-12 md:pt-24 md:pb-20">
          <span className="inline-block rounded-control bg-blue-tint px-2.5 py-1 text-sm font-medium text-blue-ink">{AGENTS_INTRO.tag}</span>
          <h2 id="agents-title" className="mt-6 max-w-4xl text-3xl leading-[1.1] font-semibold tracking-[-0.03em] md:text-5xl">
            {AGENTS_INTRO.headline} <span className="text-text-2">{AGENTS_INTRO.sub}</span>
          </h2>
        </header>

        {/* Phones and tablets: a tab bar that stays under the site bar and follows the panel in view. */}
        <nav aria-label="Assistant tabs" className="sticky top-14 z-20 px-3 py-2.5 lg:hidden">
          <ul
            ref={tabs}
            className="flex overflow-x-auto rounded-[12px] border-[0.5px] border-line-3 bg-page/85 p-1 shadow-[0_10px_30px_-18px_rgb(16_17_18/0.35)] backdrop-blur-md [scrollbar-width:none]"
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

function AgentPanel({ agent }) {
  const plan = planByCode(agent.code)
  return (
    <article id={`agent-${agent.code}`} data-agent={agent.code} aria-labelledby={`agent-${agent.code}-title`} className="scroll-mt-32 border-b-[0.5px] border-line-2 last:border-b-0 lg:scroll-mt-16">
      <div className="px-4 pt-14 pb-10 md:px-12">
        <p className="mb-3 font-mono text-xs tracking-wide text-text-2 uppercase lg:hidden">{plan.name}</p>
        <h3 id={`agent-${agent.code}-title`} className="max-w-xl text-2xl leading-snug font-medium tracking-[-0.02em] md:text-[1.75rem]">
          {agent.lead} <span className="font-normal text-text-2">{agent.text}</span>
        </h3>
        <p className="mt-3 text-sm text-text-2">
          <span className="sr-only">{plan.name}: </span>
          {plan.limitsText}
        </p>
      </div>
      <div aria-hidden="true" className={cx(SCENE_BG[agent.code] || 'agent-glass-bg', 'relative overflow-hidden border-t-[0.5px] border-line-2 px-4 py-10 md:px-10 md:py-14')}>
        <AgentScene code={agent.code} />
      </div>
    </article>
  )
}
