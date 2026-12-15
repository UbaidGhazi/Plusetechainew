import { useRef } from 'react'
import { cx } from '../../lib/cx.js'
import { useLoop } from './useLoop.js'

// One layered "app scene" per assistant in the Agents section: a main panel (table, board,
// calendar, chat, browser or search) with one or two cards stacked with it, each playing that
// assistant's work on a loop while on screen. Decoration only: the panel heading says the same in
// words. Sample data only.
// Two layouts (website review, 16 Dec 2026): a tall one for the box beside the words on desktop
// (drawn 600 px wide), and a phone one (drawn 360 px wide) with the main part on top, one part
// under it and the rest left out, so the text stays readable. The Agents section scales the drawing
// to fill its box.

export function AgentScene({ code, phone = false }) {
  const Scene = SCENES[code]
  return (
    <div className={cx('relative text-left text-[12px] leading-snug', phone ? 'w-[360px]' : 'w-[600px]')}>
      <Scene phone={phone} />
    </div>
  )
}

/* ---------- Shared pieces ---------- */

const P = {
  doc: 'M4 2.5h5.5L12 5v8.5H4zM9.5 2.5V5H12',
  check: 'M3 3h10v10H3zM5.5 8l2 2 3-3.5',
  chat: 'M3 3.5h10v7H7l-3 2.5v-2.5H3z',
  clock: 'M8 4.5V8l2.5 1.5M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12z',
  cal: 'M3 4h10v9H3zM3 6.5h10M5.5 2.5v3M10.5 2.5v3',
  user: 'M8 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM3 13.5c0-2.5 2.2-4 5-4s5 1.5 5 4',
  note: 'M2.5 3.5h11v9h-11zM5 7h2.5M5 9.5h4',
  plus: 'M8 3.5v9M3.5 8h9',
  spark: 'M8 2.5 9.2 6.8 13.5 8l-4.3 1.2L8 13.5 6.8 9.2 2.5 8l4.3-1.2z',
  phone: 'M4 2.5h2l1 3-1.5 1a7 7 0 0 0 4 4l1-1.5 3 1v2a1.5 1.5 0 0 1-1.5 1.5A10 10 0 0 1 2.5 4 1.5 1.5 0 0 1 4 2.5z',
  globe: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM2 8h12M8 2c2 2 2 10 0 12M8 2c-2 2-2 10 0 12',
  share: 'M5 8.5 11 5M5 7.5l6 3.5M4.5 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM11.5 6a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM11.5 13a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  more: 'M8 3.5v.1M8 8v.1M8 12.5v.1',
  up: 'M8 12.5v-9M4.5 7 8 3.5 11.5 7',
}

function Ico({ d, className = 'size-3.5' }) {
  return (
    <svg viewBox="0 0 16 16" className={cx('shrink-0 text-text-2', className)}>
      <path d={d} stroke="currentColor" strokeWidth="1.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

const AVATAR = ['bg-blue', 'bg-purple', 'bg-booked-ink', 'bg-due-ink', 'bg-coral', 'bg-assigned-ink']

function Avatar({ name, i = 0, size = 'size-4' }) {
  return (
    <span className={cx('flex shrink-0 items-center justify-center rounded-pill text-[8px] font-semibold text-white', size, AVATAR[i % AVATAR.length])}>
      {name[0]}
    </span>
  )
}

/** A white app panel: optional header row, rounded, hairline border, soft violet shadow. */
function Panel({ title, icon, right, className, children }) {
  return (
    <div className={cx('scene-shadow relative overflow-hidden rounded-[14px] border-[0.5px] border-line-3 bg-page/95 backdrop-blur-md', className)}>
      {title && (
        <div className="flex items-center justify-between border-b-[0.5px] border-line-3 px-3.5 py-2.5">
          <span className="flex items-center gap-1.5 font-medium text-text-strong">
            {icon && <Ico d={icon} />} {title}
          </span>
          {right}
        </div>
      )}
      {children}
    </div>
  )
}

/** A status chip; a new `children` value fades in. */
function Tag({ tone = 'bg-soft-2 text-text', className, children }) {
  return (
    <span key={String(children)} className={cx('agent-in inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap', tone, className)}>
      {children}
    </span>
  )
}

const TONE = {
  blue: 'bg-blue-tint text-blue-ink',
  purple: 'bg-assigned-bg text-assigned-ink',
  amber: 'bg-due-bg text-due-ink',
  green: 'bg-mint text-booked-ink',
  red: 'bg-danger-bg text-danger',
  grey: 'bg-soft-2 text-text-2',
}

const link = 'underline decoration-line-4 underline-offset-[3px]'

/** `text` revealed over steps [from, to]. */
const typed = (text, step, from, to) => text.slice(0, Math.round(text.length * Math.min(1, Math.max(0, (step - from) / (to - from)))))

function Caret({ on }) {
  return on ? <span className="agent-caret ml-px inline-block h-3 w-px translate-y-0.5 bg-text" /> : null
}

function Dots() {
  return (
    <span className="inline-flex gap-1 rounded-[10px] bg-soft-2 px-2.5 py-2">
      {[0, 1, 2].map((i) => (
        <span key={i} className="agent-dot size-1 rounded-pill bg-muted" style={{ animationDelay: `${i * 150}ms` }} />
      ))}
    </span>
  )
}

function Bubble({ me, tone, children }) {
  return (
    <div className={cx('agent-in flex', me ? 'justify-end' : 'justify-start')}>
      <span className={cx('max-w-[82%] rounded-[12px] px-2.5 py-1.5', tone || (me ? 'bg-dark-2 text-white' : 'bg-soft-2 text-text'))}>{children}</span>
    </div>
  )
}

/** Concentric rings with a slowly turning dashed ring and a dot travelling round it. */
function Orbit({ className, center, chips }) {
  return (
    <div className={cx('relative aspect-square shrink-0', className)}>
      <div className="absolute inset-0 rounded-pill border-[0.5px] border-line-4" />
      <div className="agent-orbit absolute inset-[17%] rounded-pill border-[0.5px] border-dashed border-line-4">
        <span className="absolute top-[-4px] left-1/2 size-2 -translate-x-1/2 rounded-pill bg-purple shadow-[0_0_10px_rgb(124_77_230/0.7)]" />
      </div>
      <div className="absolute inset-[33%] flex flex-col items-center justify-center rounded-pill border-[0.5px] border-white/80 scene-shadow bg-page">
        {center}
      </div>
      {chips.map(([text, tone, pos], i) => (
        <span
          key={text}
          className={cx('scene-float absolute rounded-control border-[0.5px] border-white/80 px-2.5 py-1 text-[12px] font-medium whitespace-nowrap shadow-[0_6px_16px_-8px_rgb(16_17_18/0.25)]', TONE[tone], pos)}
          style={{ animationDelay: `${i * -1.3}s` }}
        >
          {text}
        </span>
      ))}
    </div>
  )
}

/* ---------- 1. Reply Studio: inbox table + reply draft ---------- */

const MESSAGES = [
  ['Lina Morales', 'Instagram', 'Are you open on weekdays after work?', 98],
  ['Jon Park', 'Facebook', 'Do you offer gift cards?', 96],
  ['Aisha Khan', 'Google', 'Is there parking nearby?', 95],
  ['Marco Diaz', 'Instagram', 'Can I come in on Saturday?', 93],
  ['Sara Lee', 'Facebook', 'Price for a group of four?', 91],
  ['Tom Walsh', 'Google', 'Do you take walk-ins?', 90],
  ['Nina Roy', 'Instagram', 'Do you have a student rate?', 88],
]
const REPLY = 'Hi Lina! Yes, we’re open until 8 pm on weekdays. Want us to save you a spot after work?'

function ReplyScene({ phone }) {
  const ref = useRef(null)
  const { step } = useLoop(ref, 22, 260)
  const ready = Math.floor(step / 3)
  const rows = phone ? MESSAGES.slice(0, 4) : MESSAGES
  return (
    <div ref={ref} className="flex flex-col">
      <Panel
        title="Messages to answer"
        icon={P.chat}
        className="w-full"
        right={
          <span className="flex items-center gap-2 text-text-2">
            <span className="flex -space-x-1">{['A', 'M', 'L'].map((n, i) => <Avatar key={n} name={n} i={i} />)}</span> Share
          </span>
        }
      >
        <div className="flex gap-2 border-b-[0.5px] border-line-3 px-3.5 py-2 text-text">
          <Tag tone={TONE.green}>All channels ▾</Tag>
          <span className="rounded-[5px] border-[0.5px] border-line-3 px-1.5 py-0.5">Sorted by newest ▾</span>
        </div>
        <table className="w-full table-fixed">
          <thead>
            <tr className="text-left text-[11px] text-text-2">
              <th className="w-[32%] px-3.5 py-1.5 font-normal">From</th>
              {!phone && <th className="w-[16%] font-normal">Tone match</th>}
              <th className="font-normal">Message</th>
              <th className="w-[24%] font-normal">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, src, msg, score], i) => (
              <tr key={name} className={cx('border-t-[0.5px] border-line-3 transition-colors duration-500', i === 0 && 'bg-blue-tint/40')}>
                <td className="px-3.5 py-[7px]">
                  <span className="flex items-center gap-1.5">
                    <span className={cx('flex size-3 shrink-0 items-center justify-center rounded-[3px] border-[0.5px]', i === 0 ? 'border-blue bg-blue text-[8px] text-white' : 'border-line-4')}>{i === 0 && '✓'}</span>
                    <span className={cx('truncate font-medium text-text-strong', link)}>{name}</span>
                  </span>
                </td>
                {!phone && <td><Tag tone={TONE.green}>{score}</Tag></td>}
                <td className="truncate pr-2 text-text-2">{phone ? msg : `${src} · ${msg}`}</td>
                <td>{i < ready ? <Tag tone={TONE.green}>Draft ready</Tag> : <Tag tone={TONE.grey}>Waiting</Tag>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>

      <Panel className={cx('z-10 self-end p-3.5', phone ? 'agents-extra -mt-5 w-[92%]' : '-mt-8 w-[80%]')}>
        <p className="text-[11px] text-text-2">Reply draft</p>
        <p className="mt-1 text-[15px] font-medium text-text-strong">Reply to Lina on Instagram</p>
        {!phone && <p className="mt-1 text-text-2">Written in your brand voice: friendly, short, no promises you haven’t approved.</p>}
        <div className="mt-3 rounded-[10px] border-[0.5px] border-line-3">
          <div className="flex items-center gap-2 border-b-[0.5px] border-line-3 px-2.5 py-2">
            <span className="text-text-2">To</span> <Avatar name="Lina" i={4} /> <span className="text-text-strong">Lina Morales</span>
            <span className="ml-auto text-text-2">Instagram DM</span>
          </div>
          <p className={cx('px-2.5 py-2 text-[13px] text-text-strong', phone ? 'min-h-[3.75rem]' : 'min-h-[4.5rem]')}>
            {typed(REPLY, step, 2, 16)}
            <Caret on={step >= 2 && step < 17} />
          </p>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <span className={cx('rounded-[7px] px-2.5 py-1 font-medium text-white transition-colors duration-300', step >= 18 ? 'bg-booked-ink' : 'bg-blue')}>{step >= 18 ? '✓ Approved' : 'Approve'}</span>
          <span className="text-text-2">Discard</span>
          <span className="ml-auto rounded-[7px] border-[0.5px] border-line-3 px-2.5 py-1 text-text">Save draft</span>
        </div>
      </Panel>
    </div>
  )
}

/* ---------- 2. Content Studio: content board + video script ---------- */

function ContentCard({ c, i, moving, phone }) {
  return (
    <div className={cx('rounded-[10px] border-[0.5px] border-line-3 bg-page p-2.5', moving && 'scene-move')}>
      <p className="flex items-center gap-1.5 font-medium text-text-strong">
        <Ico d={P.spark} /> <span className={cx('truncate', link)}>{c[0]}</span>
      </p>
      <div className="mt-1.5 space-y-1 text-text">
        <p className="flex items-center gap-1.5"><Ico d={P.cal} /> {c[1]}</p>
        <p className="flex items-center gap-1.5 truncate"><Ico d={P.share} /> {c[2]}</p>
        <p className="flex items-center gap-1.5"><Ico d={P.user} /> <Avatar name={c[3]} i={i} /> {c[3]}</p>
        {!phone && <p className="flex items-center gap-1.5 truncate text-text-2"><Ico d={P.note} /> {c[4]}</p>}
      </div>
      {!phone && (
        <div className="mt-2 flex items-center gap-2 text-text-2">
          <Ico d={P.doc} /> <Ico d={P.check} /> <Ico d={P.chat} />
          <span className="ml-auto flex items-center gap-0.5 text-[10px]"><Ico d={P.clock} className="size-3" />{c[5]}</span>
        </div>
      )}
    </div>
  )
}

const IDEAS = [['Spring checklist', 'Mar 4', 'Instagram post', 'Mia', 'Set next step…', '3d']]
const DRAFTING = [['3 tips before you book', 'Mar 2', 'Instagram carousel', 'Ava', 'Caption drafted', '1d']]
const MOVER = ['Weekend offer', 'Mar 3', 'Short video · 30 s', 'Sam', 'Script ready for review', '2d']
const READY = [['Meet the team', 'Feb 28', 'Facebook post', 'Leo', 'Approved by owner', '4d']]
const SCRIPT = ['Hook: “Three things to check before you book.”', 'Show the team setting up for the day.', 'End: “Message us to save your spot.”']

function ContentScene({ phone }) {
  const ref = useRef(null)
  const { step } = useLoop(ref, 6, 1300)
  const moved = step >= 3
  const cols = [
    ['Ideas', 'bg-due-ink', IDEAS],
    ['Drafting', 'bg-blue', moved ? DRAFTING : [...DRAFTING, MOVER]],
    ['Ready', 'bg-purple', moved ? [MOVER, ...READY] : READY],
  ]
  return (
    <div ref={ref} className="flex flex-col">
      <div className="grid grid-cols-3 gap-2">
        {cols.map(([name, dot, cards]) => (
          <div key={name} className={cx('overflow-hidden rounded-[14px] border-[0.5px] border-line-3 scene-shadow bg-soft/90 p-2', phone ? 'h-[15.5rem]' : 'h-[19rem]')}>
            <div className="mb-2 flex items-center gap-1.5 px-1 font-medium text-text-strong">
              <span className={cx('size-2 shrink-0 rounded-pill', dot)} /> {name}
              <span className="rounded-[4px] border-[0.5px] border-line-3 px-1 text-[10px] text-text-2">{cards.length}</span>
            </div>
            <div className="space-y-2">
              {cards.map((c, i) => <ContentCard key={c[0]} c={c} i={i + name.length} moving={moved && c === MOVER} phone={phone} />)}
            </div>
          </div>
        ))}
      </div>

      <Panel className={cx('z-10 self-end p-3.5', phone ? 'agents-extra -mt-12 w-[90%]' : '-mt-16 w-[62%]')}>
        <div className="flex items-center justify-between">
          <p className="text-[11px] text-text-2">Short-video script · 30 s</p>
          {step >= 5 && <Tag tone={TONE.green}>✓ Ready to film</Tag>}
        </div>
        <p className="mt-1 font-medium text-text-strong">Weekend offer</p>
        <ol className="mt-2 space-y-1.5 text-text">
          {SCRIPT.map((line, i) => (
            <li key={line} className={cx('flex gap-1.5 transition-opacity duration-500', step >= i + 1 ? 'opacity-100' : 'opacity-0')}>
              <span className="font-mono text-text-2">{i + 1}.</span> {line}
            </li>
          ))}
        </ol>
      </Panel>
    </div>
  )
}

/* ---------- 3. WhatsApp Lead Desk: chat + lead record + saved replies ---------- */

const WA_STAGES = [['New lead', 'blue'], ['Quote sent', 'purple'], ['Follow up', 'amber'], ['Booked', 'green']]

function WhatsAppScene({ phone }) {
  const ref = useRef(null)
  const { step } = useLoop(ref, 7, 1300)
  const stage = step >= 7 ? 3 : step >= 5 ? 2 : step >= 4 ? 1 : 0
  const chat = (
    <Panel
      className={phone ? 'h-[14rem] w-full' : 'h-[25rem]'}
      title={<span className="flex items-center gap-2"><Avatar name="Priya" i={2} size="size-5" /> Priya Nair <span className="size-1.5 rounded-pill bg-booked-ink" /></span>}
      right={<span className="text-text-2">WhatsApp</span>}
    >
      {/* Like a real chat: the newest messages sit at the bottom, older ones scroll away. */}
      <div className="absolute inset-x-0 top-[2.6rem] bottom-12 flex flex-col justify-end gap-2 overflow-hidden px-3">
        <Bubble>Hi! Can I get a price for two rooms? 🙂</Bubble>
        {step >= 1 && <Bubble me tone="bg-mint text-booked-ink">Thanks for your message! A team member will reply within the hour.</Bubble>}
        {step >= 2 && <p className="agent-in text-center text-[10px] text-text-2">Saved reply used · Greeting</p>}
        {step >= 3 && <Bubble>Great, it’s for this Friday.</Bubble>}
        {step === 3 && <div className="flex justify-end"><Dots /></div>}
        {step >= 4 && <Bubble me>Here’s your quote for two rooms on Friday. ✓✓</Bubble>}
        {step >= 6 && <Bubble>Perfect, please book it!</Bubble>}
      </div>
      <div className="absolute inset-x-3 bottom-3 flex items-center rounded-pill border-[0.5px] border-line-3 px-3 py-1.5 text-text-2">
        Message <span className="ml-auto flex size-5 items-center justify-center rounded-pill bg-booked-ink text-white">↑</span>
      </div>
    </Panel>
  )
  const lead = (
    <Panel className={cx('p-3.5', phone && 'agents-extra z-10 -mt-4 w-[94%] self-center')}>
      <div className="flex items-center justify-between">
        <p className="text-[15px] font-medium text-text-strong">Priya Nair</p>
        <Tag tone={TONE[WA_STAGES[stage][1]]}>{WA_STAGES[stage][0]}</Tag>
      </div>
      <div className="mt-3 flex gap-1">
        {WA_STAGES.map(([s], i) => (
          <div key={s} className="min-w-0 flex-1">
            <div className={cx('h-1.5 rounded-pill transition-colors duration-500', i <= stage ? 'bg-booked-ink' : 'bg-soft-2')} />
            <p className={cx('mt-1 truncate text-[10px]', i <= stage ? 'text-text-strong' : 'text-text-2')}>{s}</p>
          </div>
        ))}
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-[11px]">
        {[['Owner', 'Sam'], ['Due', 'Today, 6 pm'], ['Request', 'Two rooms, Fri']].map(([k, v]) => (
          <div key={k} className="rounded-[8px] bg-soft p-2">
            <dt className="text-text-2">{k}</dt>
            <dd className="mt-0.5 font-medium text-text-strong">{v}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  )
  if (phone) {
    return (
      <div ref={ref} className="flex flex-col">
        {chat}
        {lead}
      </div>
    )
  }
  return (
    <div ref={ref} className="grid grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] gap-3">
      {chat}
      <div className="flex flex-col gap-3">
        {lead}
        <Panel title="Saved replies" icon={P.chat} right={<span className="text-text-2">3 of 3</span>}>
          <div className="space-y-1.5 p-3">
            {['Greeting', 'Away message', 'Price request'].map((r, i) => {
              const used = (i === 0 && step >= 1 && step < 3) || (i === 2 && step >= 4 && step < 6)
              return (
                <div key={r} className={cx('flex items-center justify-between rounded-[8px] border-[0.5px] px-2.5 py-1.5 transition-colors duration-300', used ? 'border-booked-ink/40 bg-mint' : 'border-line-3')}>
                  <span className="text-text-strong">{r}</span>
                  <span className="text-[11px] text-text-2">{used ? 'Used just now' : 'Up to date'}</span>
                </div>
              )
            })}
          </div>
        </Panel>
      </div>
    </div>
  )
}

/* ---------- 4. Review Assistant: ask box + review list, rating orbit ---------- */

const REVIEWS = [
  ['Emma R.', 5, 'Quick, friendly and on time.'],
  ['David S.', 5, 'Best service in the area.'],
  ['Hana T.', 4, 'Great work, parking was tricky.'],
  ['Luis M.', 5, 'Booked online in a minute.'],
  ['Grace K.', 3, 'Good, but a long wait.'],
]
const ASK = 'Draft replies for this week’s reviews'

/** An ask box and its answer list, with the orbit tucked under the list (Review and Unified). */
function AskAndOrbit({ phone, ask, answer, orbit }) {
  return (
    <div className="flex flex-col">
      {ask}
      <div className="mt-2">{answer}</div>
      <div className={cx('flex justify-center', phone ? 'agents-extra -mt-1' : '-mt-2')}>{orbit}</div>
    </div>
  )
}

function ReviewScene({ phone }) {
  const ref = useRef(null)
  const { step } = useLoop(ref, 14, 330)
  const text = typed(ASK, step, 0, 5)
  const rows = phone ? REVIEWS.slice(0, 4) : REVIEWS
  return (
    <div ref={ref}>
      <AskAndOrbit
        phone={phone}
        ask={
          <Panel className="w-full px-3.5 py-3">
            <div className="flex items-center">
              <span className={cx('text-[13px]', text ? 'text-text-strong' : 'text-text-2')}>{text || 'Ask something…'}<Caret on={step < 6} /></span>
              <span className={cx('ml-auto flex size-6 items-center justify-center rounded-[7px] text-white transition-colors duration-300', step >= 5 ? 'bg-blue' : 'bg-blue/40')}>↑</span>
            </div>
          </Panel>
        }
        answer={
          <Panel className="w-full px-3.5 py-3">
            <p className="text-[11px] text-text-2">{step >= 6 ? `${Math.min(rows.length, step - 5)} reviews ready to reply` : 'Looking at this week…'}</p>
            <div className="mt-2 space-y-2">
              {rows.map(([name, stars, text], i) => (
                <div key={name} className={cx('flex items-center gap-2 transition-opacity duration-500', step >= 6 + i ? 'opacity-100' : 'opacity-0')}>
                  <span className="agent-review-stars w-14 shrink-0 text-[11px] tracking-tight">{'★'.repeat(stars)}<span className="text-line-4">{'★'.repeat(5 - stars)}</span></span>
                  <span className="shrink-0 font-medium text-text-strong">{name}</span>
                  <span className="truncate text-text-2">{text}</span>
                  <Tag tone={stars >= 4 ? TONE.green : TONE.amber} className="ml-auto">{stars >= 4 ? 'Draft ready' : 'For owner'}</Tag>
                </div>
              ))}
            </div>
          </Panel>
        }
        orbit={
          <Orbit
            className={phone ? 'w-[13rem]' : 'w-[16rem]'}
            center={
              <>
                <span className="font-display text-3xl font-semibold text-text-strong">4.8</span>
                <span className="agent-review-stars text-[11px]">★★★★★</span>
                <span className="text-[10px] text-text-2">128 reviews</span>
              </>
            }
            chips={[
              ['Friendly staff · 82%', 'green', 'top-[18%] -left-[30%]'],
              ['+14 new this month', 'amber', 'top-[10%] -right-[32%]'],
              ['On time · 64%', 'blue', 'bottom-[20%] -left-[22%]'],
              ['Parking · 28%', 'purple', 'bottom-[12%] -right-[20%]'],
            ]}
          />
        }
      />
    </div>
  )
}

/* ---------- 5. Booking Assistant: week calendar + request ---------- */

const DAYS = ['Mon 10', 'Tue 11', 'Wed 12', 'Thu 13', 'Fri 14']
const HOURS = ['9 am', '11 am', '1 pm', '3 pm']
const BOOKED = [[0, 0, 'Ella M.'], [1, 2, 'Ravi S.'], [2, 1, 'Noah P.'], [4, 0, 'Ava K.'], [0, 3, 'Tom W.'], [4, 2, 'Lina M.']]

function BookingScene({ phone }) {
  const ref = useRef(null)
  const { step } = useLoop(ref, 5, 1400)
  const confirmed = step >= 3
  const timeline = [['Request received', 1], ['Sent to front desk', 2], ['Confirmed by staff', 3], ['Reminder sent to Dana', 4]]
  return (
    <div ref={ref} className="flex flex-col">
      <Panel title="Week of March 10" icon={P.cal} className="w-full" right={<span className="text-text-2">Requests · 3</span>}>
        <div className="grid grid-cols-[2.6rem_repeat(5,1fr)] text-[11px]">
          <span />
          {DAYS.map((d) => <span key={d} className="truncate border-l-[0.5px] border-line-3 px-1.5 py-1.5 text-text-2">{d}</span>)}
          {HOURS.map((h, r) => (
            <div key={h} className="contents">
              <span className="border-t-[0.5px] border-line-3 px-1.5 py-1.5 text-text-2">{h}</span>
              {DAYS.map((d, c) => {
                const b = BOOKED.find(([x, y]) => x === c && y === r)
                const req = c === 3 && r === 3
                return (
                  <div key={d} className={cx('border-t-[0.5px] border-l-[0.5px] border-line-3 p-1', phone ? 'h-[3.1rem]' : 'h-[3.7rem]')}>
                    {b && <div className="h-full overflow-hidden rounded-[6px] border-l-2 border-blue bg-blue-tint/70 px-1.5 py-1 text-blue-ink"><p className="truncate font-medium">{b[2]}</p><p className="text-[10px]">Booked</p></div>}
                    {req && step >= 1 && (
                      <div className={cx('agent-in h-full overflow-hidden rounded-[6px] px-1.5 py-1 transition-colors duration-500', confirmed ? 'border-l-2 border-booked-ink bg-mint text-booked-ink' : 'border border-dashed border-purple bg-assigned-bg/70 text-assigned-ink')}>
                        <p className="truncate font-medium">Dana Lee</p>
                        <p className="text-[10px]">{confirmed ? '✓ Confirmed' : 'Request'}</p>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      </Panel>

      <Panel className={cx('z-10 self-start p-3.5', phone ? 'agents-extra -mt-8 ml-2 w-[80%]' : '-mt-16 ml-3 w-[52%]')}>
        <div className="flex items-center justify-between">
          <p className="text-[11px] text-text-2">New request · booking page</p>
          <Tag tone={confirmed ? TONE.green : TONE.amber}>{confirmed ? 'Confirmed' : 'Pending'}</Tag>
        </div>
        <p className="mt-1.5 flex items-center gap-2 text-[15px] font-medium text-text-strong"><Avatar name="Dana" i={3} size="size-6" /> Dana Lee</p>
        <dl className="mt-3 space-y-1.5">
          {[['Service', 'Cleaning'], ['Preferred', 'Thu 13, 3:00 pm'], ['Contact', '416-555-0119']].map(([k, v]) => (
            <div key={k} className="flex justify-between"><dt className="text-text-2">{k}</dt><dd className="text-text-strong">{v}</dd></div>
          ))}
        </dl>
        {!phone && (
          <ol className="mt-3 space-y-1.5 border-t-[0.5px] border-line-3 pt-3">
            {timeline.map(([t, at]) => (
              <li key={t} className="flex items-center gap-2">
                <span className={cx('flex size-3.5 items-center justify-center rounded-pill text-[8px] text-white transition-colors duration-500', step >= at ? 'bg-booked-ink' : 'bg-line-4')}>✓</span>
                <span className={step >= at ? 'text-text-strong' : 'text-text-2'}>{t}</span>
              </li>
            ))}
          </ol>
        )}
        <div className="mt-3 flex gap-2">
          <span className={cx('rounded-[7px] px-2.5 py-1 font-medium text-white', confirmed ? 'bg-booked-ink' : 'bg-blue')}>{confirmed ? '✓ Confirmed' : 'Confirm'}</span>
          <span className="rounded-[7px] border-[0.5px] border-line-3 px-2.5 py-1 text-text">Suggest a time</span>
        </div>
      </Panel>
    </div>
  )
}

/* ---------- 6. Website Lead Desk: site chat + lead list + FAQ match ---------- */

const SITE_LEADS = [
  ['Maya Chen', 'Saturday availability', 'Assigned', 'purple'],
  ['Omar Haddad', 'Quote for a repair', 'New', 'blue'],
  ['Ella Moreau', 'Price list', 'Booked', 'green'],
  ['Lucas Martin', 'Opening hours', 'Booked', 'green'],
]

function WebsiteScene({ phone }) {
  const ref = useRef(null)
  const { step } = useLoop(ref, 6, 1300)
  const all = step >= 5 ? [['Noah Kim', 'Walk-in spot, today', 'New', 'blue'], ...SITE_LEADS.slice(0, 3)] : SITE_LEADS
  const leads = phone ? all.slice(0, 3) : all
  const site = (
    <Panel className={phone ? 'h-[14.5rem] w-full' : 'h-[25rem]'}>
      <div className="flex items-center gap-1.5 border-b-[0.5px] border-line-3 bg-soft px-3 py-2">
        {['win-dot-close', 'win-dot-min', 'win-dot-max'].map((c) => <span key={c} className={cx('size-2 rounded-pill', c)} />)}
        <span className="mx-auto flex items-center gap-1 rounded-[6px] bg-page px-5 py-0.5 text-[10px] text-text-2"><Ico d={P.globe} className="size-3" /> yourbusiness.com</span>
      </div>
      <div className="space-y-2 p-4">
        <div className="h-3 w-1/2 rounded-pill bg-soft-2" />
        <div className="h-2 w-3/4 rounded-pill bg-soft-2" />
        <div className="h-2 w-2/3 rounded-pill bg-soft-2" />
        {!phone && <div className="mt-3 grid grid-cols-3 gap-2">{[0, 1, 2].map((i) => <div key={i} className="h-12 rounded-[8px] bg-soft-2" />)}</div>}
      </div>
      <div className={cx('absolute right-3 bottom-3 rounded-[12px] border-[0.5px] border-line-3 bg-page shadow-[0_16px_40px_-16px_rgb(16_17_18/0.3)]', phone ? 'w-[82%]' : 'w-[86%]')}>
        <div className="flex items-center gap-1.5 rounded-t-[12px] bg-dark-2 px-3 py-2 text-white">
          <span className="size-1.5 rounded-pill bg-booked-ink" /> Ask us anything
        </div>
        {/* Like a real chat: the newest messages sit at the bottom, older ones scroll away. */}
        <div className={cx('flex flex-col justify-end gap-1.5 overflow-hidden p-2.5', phone ? 'h-28' : 'h-48')}>
          <Bubble me>Do you take walk-ins today?</Bubble>
          {step === 1 && <Dots />}
          {step >= 2 && <Bubble>Yes, weekdays 9 to 5. Want us to hold a spot for you?</Bubble>}
          {step >= 2 && <p className="agent-in text-[10px] text-booked-ink">✓ From your approved FAQ</p>}
          {step >= 3 && <Bubble me>Yes please, I’m Noah. 416-555-0144</Bubble>}
          {step >= 4 && <Bubble>Thanks Noah! The front desk will confirm shortly.</Bubble>}
        </div>
      </div>
    </Panel>
  )
  const list = (
    <Panel title="Website leads" icon={P.globe} className={cx(phone && 'agents-extra z-10 -mt-4 w-[94%] self-center')} right={<span className="text-text-2">Today</span>}>
      {leads.map(([name, req, status, tone], i) => (
        <div key={name} className={cx('flex items-center gap-2 border-t-[0.5px] border-line-3 px-3.5 py-2 first:border-t-0', i === 0 && step >= 5 && 'agent-in bg-blue-tint/40')}>
          <Avatar name={name} i={i + 1} />
          <span className="min-w-0 flex-1">
            <span className={cx('block truncate font-medium text-text-strong', link)}>{name}</span>
            <span className="block truncate text-[11px] text-text-2">{req}</span>
          </span>
          <Tag tone={TONE[tone]}>{status}</Tag>
        </div>
      ))}
    </Panel>
  )
  if (phone) {
    return (
      <div ref={ref} className="flex flex-col">
        {site}
        {list}
      </div>
    )
  }
  return (
    <div ref={ref} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
      {site}
      <div className="flex flex-col gap-3">
        {list}
        <Panel className="p-3.5">
          <div className="flex items-center justify-between">
            <p className="font-medium text-text-strong">FAQ match</p>
            <span className="font-mono text-booked-ink">{step >= 2 ? '94%' : '—'}</span>
          </div>
          <div className="mt-2 h-1.5 rounded-pill bg-soft-2">
            <div className="h-full rounded-pill bg-booked-ink transition-[width] duration-700" style={{ width: step >= 2 ? '94%' : '0%' }} />
          </div>
          <p className="mt-2 text-[11px] text-text-2">No match? The visitor gets a contact form. Nothing is made up.</p>
        </Panel>
      </div>
    </div>
  )
}

/* ---------- 7. AI Receptionist: live call + callback summary + call log ---------- */

const TRANSCRIPT = [
  ['Caller', 'Hi, can someone call me back about a quote?'],
  ['Assistant', 'Of course. May I have your name?'],
  ['Caller', 'Omar. After 5 pm works best.'],
  ['Assistant', 'Thanks Omar, the team will call you after 5.'],
]

function ReceptionistScene({ phone }) {
  const ref = useRef(null)
  const { step } = useLoop(ref, 5, 1500)
  const secs = 38 + step * 11
  const call = (
    <Panel className={cx('p-3.5', phone ? 'w-full' : 'h-[25rem]')}>
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-1.5 font-medium text-text-strong"><Ico d={P.phone} /> Incoming call</p>
        <span className="flex items-center gap-1 font-mono text-danger">
          <span className="agent-rec size-1.5 rounded-pill bg-coral" />
          {String(Math.floor(secs / 60)).padStart(2, '0')}:{String(secs % 60).padStart(2, '0')}
        </span>
      </div>
      <p className="mt-1 font-mono text-[11px] text-text-2">+1 416 555 0182 · after hours</p>
      <div className={cx('mt-3 flex items-center justify-center gap-[3px] rounded-[10px] bg-soft-2', phone ? 'h-9' : 'h-12')}>
        {Array.from({ length: 30 }, (_, i) => (
          <span key={i} className={cx('scene-wave w-[2.5px] rounded-pill bg-purple', phone ? 'h-6' : 'h-8')} style={{ animationDelay: `${(i % 7) * -0.16}s` }} />
        ))}
      </div>
      {!phone && (
        <div className="mt-3 flex gap-3 border-b-[0.5px] border-line-3 pb-1.5 text-[11px] text-text-2">
          <span>Call</span><span className="font-medium text-text-strong">Transcript</span><span>Details</span>
        </div>
      )}
      <div className={cx('mt-2 space-y-2', phone && 'min-h-[8.5rem]')}>
        {TRANSCRIPT.map(([who, line], i) =>
          step >= i && (!phone || i >= step - 2) ? (
            <div key={line} className="agent-in">
              <span className={cx('font-semibold', who === 'Caller' ? 'text-blue-ink' : 'text-assigned-ink')}>{who}</span>
              <p className="text-text">{line}</p>
            </div>
          ) : null,
        )}
      </div>
    </Panel>
  )
  const summary = (
    <Panel className={cx('p-3.5', phone && 'agents-extra z-10 -mt-4 w-[94%] self-center')}>
      <div className="flex items-center justify-between">
        <p className="text-[11px] text-text-2">Callback summary · to staff</p>
        {step >= 4 ? <Tag tone={TONE.green}>✓ Sent to Hana</Tag> : <Tag tone={TONE.grey}>Writing…</Tag>}
      </div>
      <dl className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
        {[['Name', 'Omar', 1], ['Wants', 'A quote', 2], ['Best time', 'After 5 pm', 3]].map(([k, v, at]) => (
          <div key={k} className="rounded-[8px] bg-soft p-2">
            <dt className="text-text-2">{k}</dt>
            <dd className={cx('mt-0.5 font-medium text-text-strong transition-opacity duration-500', step >= at ? 'opacity-100' : 'opacity-0')}>{v}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  )
  if (phone) {
    return (
      <div ref={ref} className="flex flex-col">
        {call}
        {summary}
      </div>
    )
  }
  return (
    <div ref={ref} className="grid grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] gap-3">
      {call}
      <div className="flex flex-col gap-3">
        {summary}
        <Panel title="Call log" icon={P.clock} right={<span className="text-text-2">Today</span>}>
          {[['5:12 pm', 'Dana Lee', 'Booked', 'green'], ['3:48 pm', 'Unknown', 'Callback', 'purple'], ['1:20 pm', 'Ravi Shah', 'Answered', 'blue']].map(([t, who, out, tone]) => (
            <div key={t} className="flex items-center gap-2 border-t-[0.5px] border-line-3 px-3.5 py-1.5 first:border-t-0">
              <span className="w-12 shrink-0 font-mono text-[11px] text-text-2">{t}</span>
              <span className="flex-1 truncate text-text-strong">{who}</span>
              <Tag tone={TONE[tone]}>{out}</Tag>
            </div>
          ))}
          <div className="border-t-[0.5px] border-line-3 px-3.5 py-2">
            <div className="flex justify-between text-[11px] text-text-2"><span>Minutes this month</span><span className="font-mono">{82 + step} / 200</span></div>
            <div className="mt-1 h-1.5 rounded-pill bg-soft-2"><div className="h-full rounded-pill bg-purple transition-[width] duration-700" style={{ width: `${((82 + step) / 200) * 100}%` }} /></div>
          </div>
        </Panel>
      </div>
    </div>
  )
}

/* ---------- 8. Unified Lead Desk: one follow-up list + channel orbit ---------- */

const DUE = [
  ['Maya Chen', 'website', 'Saturday availability, due 2 pm'],
  ['Omar Haddad', 'phone', 'Callback after 5 pm'],
  ['Priya Nair', 'website', 'Waiting on a quote'],
  ['Noah Patel', 'phone', 'Overdue since yesterday'],
  ['Dana Lee', 'phone', 'Cleaning next week'],
  ['Ella Moreau', 'website', 'Asked for the price list'],
]
const ASK_DUE = 'Show leads due today'

function OmniScene({ phone }) {
  const ref = useRef(null)
  const { step } = useLoop(ref, 12, 700)
  const text = typed(ASK_DUE, step, 0, 3)
  const focus = step - 4
  const rows = phone ? DUE.slice(0, 4) : DUE
  return (
    <div ref={ref}>
      <AskAndOrbit
        phone={phone}
        ask={
          <Panel className="w-full px-3.5 py-3">
            <div className="flex items-center">
              <span className={cx('text-[13px]', text ? 'text-text-strong' : 'text-text-2')}>{text || 'Ask something…'}<Caret on={step < 4} /></span>
              <span className={cx('ml-auto flex size-6 items-center justify-center rounded-[7px] text-white', step >= 3 ? 'bg-blue' : 'bg-blue/40')}>↑</span>
            </div>
          </Panel>
        }
        answer={
          <Panel className="w-full px-3.5 py-3">
            <p className="text-[11px] text-text-2">{rows.length} leads ready for follow-up · one list</p>
            <div className="mt-2 space-y-1">
              {rows.map(([name, ch, why], i) => (
                <div key={name} className={cx('flex items-center gap-2 rounded-[7px] px-1.5 py-1 transition-colors duration-500', focus === i && 'bg-blue-tint/60')}>
                  <span className={cx('flex size-5 shrink-0 items-center justify-center rounded-[5px]', ch === 'phone' ? 'bg-assigned-bg' : 'bg-blue-tint')}>
                    <Ico d={ch === 'phone' ? P.phone : P.globe} className={cx('size-3', ch === 'phone' ? 'text-assigned-ink' : 'text-blue-ink')} />
                  </span>
                  <span className="shrink-0 font-medium text-text-strong">{name}</span>
                  <span className="truncate text-text-2">{why}</span>
                </div>
              ))}
            </div>
          </Panel>
        }
        orbit={
          <Orbit
            className={phone ? 'w-[13rem]' : 'w-[16rem]'}
            center={
              <>
                <span className="flex size-10 items-center justify-center rounded-[10px] bg-dark-2 font-display text-lg font-semibold text-white">P</span>
                <span className="mt-1 text-[10px] text-text-2">One inbox</span>
              </>
            }
            chips={[
              ['Phone call', 'purple', 'top-[18%] -left-[22%]'],
              ['Owner: Sam', 'amber', 'top-[10%] -right-[22%]'],
              ['Website chat', 'blue', 'bottom-[20%] -left-[26%]'],
              ['Due in 2 h', 'green', 'bottom-[12%] -right-[18%]'],
            ]}
          />
        }
      />
    </div>
  )
}

const SCENES = {
  reply_studio: ReplyScene,
  content_studio: ContentScene,
  whatsapp_lead_desk_care: WhatsAppScene,
  review_reply_desk: ReviewScene,
  booking_assist: BookingScene,
  website_lead_desk: WebsiteScene,
  ai_receptionist: ReceptionistScene,
  phone_web_lead_desk: OmniScene,
}
