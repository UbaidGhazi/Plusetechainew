import { useEffect, useRef, useState } from 'react'
import { planByCode } from '@pulse/shared'
import { buttonClasses } from '../../components/ui/buttonStyles.js'
import { cx } from '../../lib/cx.js'
import { AGENT_ACTIONS, AGENTS, AGENTS_INTRO } from './content.js'
import { AgentScene } from './AgentScenes.jsx'
import { PlanStatus } from './PlanStatus.jsx'
import { SampleBadge } from './SampleLabel.jsx'
import { clamp01 } from './useScrollVars.js'

// The eight assistants as one app window (website review, 16 Dec 2026, after the reference app's
// overview screen). The window pins while you scroll: on the left a list of the eight assistants as
// buttons (a sliding row on phones and tablets), on the right the current one's words, a sky blue
// card with its plan, and a layered scene of its work (AgentScenes.jsx, decoration only). Scrolling
// down moves to the next assistant and its button turns navy; a button jumps to its assistant.
// Nothing moves by itself. The four live assistants come first, under "Available now", then the
// four coming soon (website review, 17 Dec 2026).

const STEP = 0.6 // screen heights scrolled per assistant

const ICONS = {
  reply_studio: 'M3 3.5h10v7H7l-3 2.5v-2.5H3z',
  content_studio: 'M8 2.5 9.2 6.8 13.5 8l-4.3 1.2L8 13.5 6.8 9.2 2.5 8l4.3-1.2z',
  whatsapp_lead_desk_care: 'M3 13l.8-2.4A5.5 5.5 0 1 1 6 12.4zM6.3 6.6c.3 1.3 1.3 2.3 2.8 2.9',
  review_reply_desk: 'M8 2.5l1.6 3.4 3.7.4-2.8 2.5.8 3.7L8 10.6l-3.3 1.9.8-3.7-2.8-2.5 3.7-.4z',
  booking_assist: 'M3 4h10v9H3zM3 6.5h10M5.5 2.5v3M10.5 2.5v3',
  website_lead_desk: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM2 8h12M8 2c2 2 2 10 0 12M8 2c-2 2-2 10 0 12',
  ai_receptionist: 'M4 2.5h2l1 3-1.5 1a7 7 0 0 0 4 4l1-1.5 3 1v2a1.5 1.5 0 0 1-1.5 1.5A10 10 0 0 1 2.5 4 1.5 1.5 0 0 1 4 2.5z',
  phone_web_lead_desk: 'M2.5 9l1.8-5.5h7.4L13.5 9v3.5h-11zM2.5 9h3.2l.8 1.5h3l.8-1.5h3.2',
}

function Icon({ code, className = 'size-4' }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[code]} />
    </svg>
  )
}

export function AgentsSection() {
  const last = AGENTS.length - 1
  const pin = useRef(null)
  const strip = useRef(null)
  const [active, setActive] = useState(0)
  const phone = usePhone()

  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      const el = pin.current
      if (!el) return
      const travel = window.innerHeight * STEP * last
      el.style.height = `${Math.round(window.innerHeight + travel)}px`
      const p = clamp01(-el.getBoundingClientRect().top / travel)
      setActive(Math.round(p * last))
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [last])

  // Phones and tablets: keep the current button in view in the sliding row (sideways only).
  useEffect(() => {
    const row = strip.current
    const item = row?.querySelector('[aria-current="true"]')
    if (!item || !row.scrollTo || row.scrollWidth <= row.clientWidth) return
    row.scrollTo({ left: item.offsetLeft - row.clientWidth / 2 + item.offsetWidth / 2, behavior: 'smooth' })
  }, [active])

  // A button scrolls the page to its assistant.
  const goTo = (e, i) => {
    e.preventDefault()
    setActive(i)
    const el = pin.current
    if (!el || typeof window.scrollTo !== 'function') return
    const top = el.getBoundingClientRect().top + window.scrollY + i * window.innerHeight * STEP + 2
    try {
      window.scrollTo({ top, behavior: 'smooth' })
    } catch {
      /* not available (tests) */
    }
  }

  return (
    <section id="agents" aria-labelledby="agents-title" className="scroll-mt-16 bg-soft">
      <header className="mx-auto max-w-7xl px-4 pt-14 pb-4 text-center md:px-12 md:pt-24">
        <span className="inline-block rounded-pill bg-blue-tint px-3 py-1 text-sm font-semibold text-blue-ink">{AGENTS_INTRO.tag}</span>
        <h2 id="agents-title" className="mx-auto mt-5 max-w-4xl text-[1.75rem] leading-[1.15] font-semibold tracking-[-0.03em] text-balance md:mt-6 md:text-[2.75rem] md:leading-[1.1]">
          {AGENTS_INTRO.headline}
        </h2>
        <p className="mx-auto mt-3 max-w-2xl text-base leading-[1.55] text-text-2 md:mt-4 md:text-lg">{AGENTS_INTRO.sub}</p>
      </header>

      <div ref={pin} className="relative">
        <div className="sticky top-0 h-dvh px-3 pt-20 pb-4 md:px-6 md:pb-6">
          <div className="agents-window mx-auto flex h-full max-w-7xl min-[1700px]:max-w-[96rem] flex-col overflow-hidden rounded-[22px] md:rounded-[28px]">
            <div aria-hidden="true" className="flex shrink-0 items-center gap-1.5 px-4 pt-3 md:px-5 md:pt-4">
              <span className="size-2.5 rounded-pill win-dot-close" />
              <span className="size-2.5 rounded-pill win-dot-min" />
              <span className="size-2.5 rounded-pill win-dot-max" />
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-3 p-3 md:gap-5 md:p-5 lg:flex-row">
              <nav aria-label="Assistants" className="shrink-0 lg:min-h-0 lg:w-[17rem] lg:overflow-y-auto lg:[scrollbar-width:none]">
                <ul ref={strip} className="flex gap-2 overflow-x-auto [scrollbar-width:none] lg:flex-col lg:gap-1.5 lg:overflow-visible">
                  {AGENTS.map((a, i) => {
                    const plan = planByCode(a.code)
                    const on = i === active
                    // A small label before the first live assistant and the first coming-soon one (wide screens).
                    const group = i === 0 ? 'Available now' : plan.comingSoon && !planByCode(AGENTS[i - 1].code).comingSoon ? 'Coming soon' : null
                    return (
                      <li key={a.code} className="shrink-0">
                        {group && <p className={cx('hidden px-3.5 pb-1 text-xs font-medium text-text-2 lg:block', i > 0 && 'pt-1.5')}>{group}</p>}
                        <a
                          href={`#agent-${a.code}`}
                          onClick={(e) => goTo(e, i)}
                          aria-current={on ? 'true' : undefined}
                          className={cx(
                            'agents-tab flex min-h-11 items-center gap-2.5 rounded-[14px] px-3.5 text-sm font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue lg:min-h-11 lg:text-[15px]',
                            on ? 'agents-tab-on' : 'text-text-strong',
                          )}
                        >
                          <Icon code={a.code} className="size-4 shrink-0" />
                          <span className="flex-1">{plan.name}</span>
                          <span className={cx('agents-badge hidden rounded-pill px-2 py-0.5 text-[11px] font-medium lg:inline', plan.comingSoon && 'agents-badge-soon')}>
                            {plan.comingSoon ? 'Soon' : 'Live'}
                          </span>
                        </a>
                      </li>
                    )
                  })}
                </ul>
              </nav>

              <div className="relative min-h-0 flex-1">
                {AGENTS.map((a, i) => (
                  <AgentPanel key={a.code} agent={a} on={i === active} phone={phone} />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
      <div aria-hidden="true" className="h-10 md:h-16" />
    </section>
  )
}

// Phones get the scenes' phone layout (main part on top, one part under it).
function usePhone() {
  const query = '(max-width: 639px)'
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches)
  useEffect(() => {
    const mq = window.matchMedia?.(query)
    if (!mq) return
    const on = () => setPhone(mq.matches)
    on()
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [])
  return phone
}

// Scale a scene to fill its box (height as well as width): down on small screens, a little up on
// big ones, so the sample text stays as large as the box allows.
function useFitScene() {
  const stage = useRef(null)
  const scene = useRef(null)
  useEffect(() => {
    if (!('ResizeObserver' in window)) return
    const fit = () => {
      const box = stage.current
      const el = scene.current
      if (!box || !el || !el.offsetHeight) return
      const s = Math.min(1.5, (box.clientHeight - 64) / el.offsetHeight, (box.clientWidth - 20) / el.offsetWidth)
      el.style.scale = String(Math.max(0.3, s))
    }
    const ro = new ResizeObserver(fit)
    ro.observe(stage.current)
    ro.observe(scene.current)
    return () => ro.disconnect()
  }, [])
  return { stage, scene }
}

function AgentPanel({ agent, on, phone }) {
  const plan = planByCode(agent.code)
  const { stage, scene } = useFitScene()
  return (
    <article
      id={`agent-${agent.code}`}
      data-agent={agent.code}
      aria-labelledby={`agent-${agent.code}-title`}
      className={cx(
        'agents-panel absolute inset-0 flex flex-col gap-3 md:gap-4 lg:grid lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)] lg:gap-6',
        on ? 'agents-panel-on' : 'invisible',
      )}
    >
      <div className="flex shrink-0 flex-col gap-3 lg:min-h-0 lg:gap-5 lg:overflow-hidden">
        <div className="px-1 lg:pt-2">
          <PlanStatus plan={plan} />
          <h3 id={`agent-${agent.code}-title`} className="mt-2.5 max-w-2xl text-[1.3rem] leading-[1.15] font-semibold tracking-[-0.025em] text-balance text-text-strong md:text-[1.75rem] lg:text-[1.625rem]">
            {agent.lead}
          </h3>
          <p className="mt-2 max-w-xl text-[0.9375rem] leading-[1.5] text-text-2 md:text-base">{agent.short}</p>
          <div className="mt-3.5 flex flex-wrap gap-2">
            {plan.comingSoon ? (
              <a href={`/demo?package=${plan.code}`} aria-label={`${AGENT_ACTIONS.demo} of ${plan.name}`} className={cx(buttonClasses(), 'hero-primary rounded-pill')}>
                {AGENT_ACTIONS.demo}
              </a>
            ) : (
              <a href={`/signup?plan=${plan.code}`} aria-label={`${AGENT_ACTIONS.choose}: ${plan.name}`} className={cx(buttonClasses(), 'hero-primary rounded-pill')}>
                {AGENT_ACTIONS.choose}
              </a>
            )}
            <a href={`/pricing#plan-${plan.code}`} aria-label={`${AGENT_ACTIONS.view}: ${plan.name}`} className={cx(buttonClasses({ variant: 'secondary' }), 'rounded-pill')}>
              {AGENT_ACTIONS.view}
            </a>
          </div>
        </div>

        {/* Phones and tablets: a thin strip with the plan's allowance. */}
        <p className="agents-card agents-extra mx-1 rounded-[12px] px-3 py-2 text-[13px] leading-snug text-dark-1 lg:hidden">
          <span className="sr-only">{plan.name}. </span>
          <span className="text-text-2">Monthly allowance: </span>
          <span className="font-semibold">{plan.limitsText}</span>
        </p>

        {/* Desktop: the plan card under the buttons, in the hero's sky blue and warm light. */}
        <div aria-hidden="true" className="agents-card hidden flex-col gap-3 rounded-[20px] p-4 lg:flex">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-[11px] bg-white/70 text-blue-ink shadow-[0_4px_12px_-6px_rgb(20_19_66/0.35)]">
              <Icon code={agent.code} className="size-[18px]" />
            </span>
            <span className="text-[15px] font-semibold text-dark-1">{plan.name}</span>
          </div>
          <div className="rounded-[14px] bg-white/60 px-3.5 py-2.5 backdrop-blur-sm">
            <p className="text-xs text-text-2">Monthly allowance</p>
            <p className="mt-0.5 text-[13px] leading-snug font-semibold text-dark-1">{plan.limitsText}</p>
          </div>
        </div>
      </div>

      {/* The scene: a layered picture of the assistant's work, with sample data. */}
      <div ref={stage} className="agents-stage relative min-h-0 flex-1 overflow-hidden rounded-[20px] md:rounded-[24px] lg:h-full">
        <SampleBadge className="absolute top-3 right-3 z-10" />
        <div aria-hidden="true" className="absolute inset-0 flex items-center justify-center pt-8">
          <div ref={scene} className="shrink-0">
            <AgentScene code={agent.code} phone={phone} />
          </div>
        </div>
      </div>
    </article>
  )
}
