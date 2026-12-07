import { useEffect, useId, useRef, useState } from 'react'
import { buttonClasses } from '../../../components/ui/buttonStyles.js'
import { cx } from '../../../lib/cx.js'
import { DemoChatPanel } from '../DemoChatPanel.jsx'
import { LeadTrackerPanel } from '../LeadTrackerPanel.jsx'
import { SampleBanner } from '../SampleBanner.jsx'
import { BANNERS, OVERDUE_EXAMPLE, SITE } from '../demoData.js'
import { CHAT_COPY, FORM_INTRO, REPLY_LIMIT } from './chatEngine.js'
import { demoReply } from './replySource.js'
import { DemoContactForm } from './DemoContactForm.jsx'

// /solutions/website-lead-desk/demo: a sample client website with the chat on it (launcher,
// panel, AI label, typing dots, handoff, contact form), and the lead tracker beside it.
// Answers come only from the 25 sample FAQs; at most 10 AI replies a session, then the form.
// "Simulate service failure" shows the fallback form. Escape closes the chat and returns focus
// to the launcher. Messages are plain text. Replies come from POST /api/demo/chat when the API is
// there (Claude picks the approved FAQ), otherwise from the scripted answers. Form details stay
// in the browser.

const LISTINGS = [
  { title: '2-bed condo', place: 'Maple Street', tint: 'price-peach' },
  { title: 'Family home', place: 'Oak Avenue', tint: 'price-blue' },
  { title: 'Studio apartment', place: 'City centre', tint: 'price-lilac' },
]

const fresh = () => ({ messages: [], replies: 0, form: null, lastAsked: '', reference: null, sessionId: crypto.randomUUID(), source: null })

export default function WebsiteDemo({ getReply = demoReply, replyDelay = 700 }) {
  const [open, setOpen] = useState(false)
  const [failure, setFailure] = useState(false)
  const [chat, setChat] = useState(fresh)
  const [typing, setTyping] = useState(false)
  const [leads, setLeads] = useState([])
  const nextId = useRef(1)
  const launcher = useRef(null)
  const input = useRef(null)
  const panelId = useId()
  const failureId = useId()

  const msg = (from, text) => ({ id: nextId.current++, from, text })
  const update = (fn) => setChat((c) => ({ ...c, ...fn(c) }))

  // Opening the chat: the greeting, or straight to the contact form when the service is down.
  function openChat() {
    setOpen(true)
    setChat((c) => {
      if (c.messages.length || c.form) return c
      return failure ? { ...c, form: 'fallback', messages: [msg('system', CHAT_COPY.fallback)] } : { ...c, messages: [msg('assistant', CHAT_COPY.greeting)] }
    })
  }
  function closeChat() {
    setOpen(false)
    launcher.current?.focus()
  }
  // Focus the question box when the chat opens and after each reply.
  useEffect(() => {
    if (open && !chat.form && !typing) input.current?.focus()
  }, [open, chat.form, typing])

  // Escape closes the chat from anywhere while it is open, and focus goes back to the launcher.
  useEffect(() => {
    if (!open) return
    const onKey = (e) => {
      if (e.key === 'Escape') closeChat()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  async function send(text) {
    update((c) => ({ messages: [...c.messages, msg('visitor', text)], lastAsked: text }))
    if (failure) {
      update((c) => ({ messages: [...c.messages, msg('system', CHAT_COPY.fallback)], form: 'fallback' }))
      return
    }
    if (chat.replies >= REPLY_LIMIT) {
      // The 11th message: no AI reply, the contact form instead.
      update((c) => ({ messages: [...c.messages, msg('system', CHAT_COPY.limit)], form: 'limit' }))
      return
    }
    setTyping(true)
    let reply
    try {
      reply = await getReply(text, { delay: replyDelay, sessionId: chat.sessionId })
    } catch {
      reply = { kind: 'fallback' }
    }
    setTyping(false)
    if (reply.kind === 'limit') {
      update((c) => ({ messages: [...c.messages, msg('system', CHAT_COPY.limit)], form: 'limit', replies: REPLY_LIMIT }))
      return
    }
    if (reply.kind === 'fallback') {
      update((c) => ({ messages: [...c.messages, msg('system', CHAT_COPY.fallback)], form: 'fallback' }))
      return
    }
    update((c) => ({
      replies: c.replies + 1,
      messages: [...c.messages, msg('assistant', reply.text)],
      form: reply.kind === 'handoff' ? 'handoff' : null,
      source: reply.source ?? c.source,
    }))
  }

  function capture(values) {
    const id = `L-${3000 + leads.length + 1}`
    const lead = {
      id,
      channel: 'Website chat',
      contact: [values.name, values.email || values.phone].join(' · '),
      request: values.request,
      status: 'New',
      next: chat.form === 'handoff' ? 'Answer the question personally' : 'Call or email back about the request',
      due: 'Today, 4:00 p.m.',
    }
    setLeads((l) => [lead, ...l])
    update(() => ({ reference: `DEMO-${id.slice(2)}` }))
  }

  function reset() {
    setOpen(false)
    setTyping(false)
    setChat(fresh())
    setLeads([])
  }

  const footer = chat.form && (
    <DemoContactForm
      key={`${chat.form}-${chat.messages.length}`}
      businessName={SITE.name}
      intro={FORM_INTRO[chat.form]}
      initialRequest={chat.lastAsked}
      reference={chat.reference}
      onSubmit={capture}
      onBack={chat.form === 'handoff' && chat.replies < REPLY_LIMIT && !chat.reference ? () => update(() => ({ form: null })) : null}
    />
  )

  return (
    <div className="space-y-6">
      <SampleBanner>{BANNERS.chat}</SampleBanner>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <label htmlFor={failureId} className="inline-flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium text-text">
            <input
              id={failureId}
              type="checkbox"
              role="switch"
              checked={failure}
              onChange={(e) => setFailure(e.target.checked)}
              className="peer sr-only"
            />
            <span aria-hidden="true" className="relative h-6 w-11 rounded-pill bg-line-4 transition-colors peer-checked:bg-danger peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-blue motion-reduce:transition-none">
              <span className={cx('absolute top-0.5 left-0.5 size-5 rounded-pill bg-page shadow transition-transform motion-reduce:transition-none', failure && 'translate-x-5')} />
            </span>
            Simulate service failure
          </label>
          <p className="font-mono text-sm text-text-2" aria-live="polite">
            AI replies: {chat.replies} of {REPLY_LIMIT}
          </p>
          {chat.source && (
            <p className="text-sm text-text-2">
              Answers: {chat.source === 'model' ? 'AI model picks the approved FAQ' : chat.source === 'rule' ? 'handed to a person by rule' : 'scripted sample matching'}
            </p>
          )}
        </div>
        <button type="button" onClick={reset} className={buttonClasses({ variant: 'secondary', className: 'min-h-11' })}>
          Reset demo
        </button>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        {/* The sample client website */}
        <section aria-labelledby="site-title" className="overflow-hidden rounded-[20px] border-[0.5px] border-line-2 bg-page shadow-[0_18px_40px_-30px_rgb(16_17_18/0.35)]">
          <div className="flex items-center gap-2 border-b border-line-1 bg-soft px-4 py-2.5" aria-hidden="true">
            <span className="size-2.5 rounded-pill bg-coral" />
            <span className="size-2.5 rounded-pill bg-due-ink/60" />
            <span className="size-2.5 rounded-pill bg-mint-2" />
            <span className="ml-3 truncate rounded-pill bg-page px-3 py-1 font-mono text-xs text-text-2">sample-realty.example</span>
          </div>
          <div className="relative min-h-[46rem]">
            <div className="p-5 md:p-8">
              <div className="flex items-center justify-between gap-3">
                <p className="text-lg font-semibold text-text-strong">{SITE.name}</p>
                <p aria-hidden="true" className="hidden gap-5 text-sm text-text-2 sm:flex">
                  <span>Listings</span>
                  <span>Sell</span>
                  <span>About</span>
                </p>
              </div>
              <h2 id="site-title" className="mt-10 max-w-md text-3xl leading-tight font-semibold tracking-[-0.03em] md:text-4xl">
                Sample client website
              </h2>
              <p className="mt-3 max-w-md text-text-2">{SITE.tagline}. Open the chat in the corner and ask a question, as a visitor would.</p>
              <ul className="mt-8 grid gap-3 sm:grid-cols-3" aria-label="Sample listings">
                {LISTINGS.map((l) => (
                  <li key={l.title} className="overflow-hidden rounded-[14px] border-[0.5px] border-line-2">
                    <div aria-hidden="true" className={cx('price-wash h-24', l.tint)} />
                    <div className="p-3">
                      <p className="text-sm font-semibold text-text-strong">{l.title}</p>
                      <p className="text-xs text-text-2">{l.place}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            {open && (
              <div
                id={panelId}
                role="dialog"
                aria-label={`${SITE.name} chat`}
                className="a-dialog absolute inset-x-3 top-3 bottom-24 z-10 flex sm:left-auto sm:w-[23rem]"
              >
                <DemoChatPanel
                  title={SITE.name}
                  messages={chat.messages}
                  typing={typing}
                  onSend={chat.form ? undefined : send}
                  disabled={typing}
                  inputRef={input}
                  inputLabel="Your question"
                  placeholder="Ask a question"
                  footer={footer}
                  className="w-full shadow-[0_24px_60px_-20px_rgb(16_17_18/0.45)]"
                  headerActions={
                    <button
                      type="button"
                      onClick={closeChat}
                      aria-label="Close chat"
                      className="a-colors grid size-11 place-items-center rounded-control text-white hover:bg-dark-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
                    >
                      <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                        <path d="M6 6l12 12M18 6L6 18" />
                      </svg>
                    </button>
                  }
                />
              </div>
            )}

            <button
              ref={launcher}
              type="button"
              onClick={() => (open ? closeChat() : openChat())}
              aria-expanded={open}
              aria-controls={open ? panelId : undefined}
              aria-label={open ? 'Close chat' : 'Open chat'}
              className="a-colors absolute right-4 bottom-4 z-10 grid size-14 place-items-center rounded-pill bg-dark-1 text-white shadow-[0_12px_30px_-10px_rgb(16_17_18/0.6)] hover:bg-dark-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
            >
              <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 5h16v11H9l-5 4V5z" />}
              </svg>
            </button>
          </div>
        </section>

        <div className="space-y-3">
          <LeadTrackerPanel leads={[...leads, OVERDUE_EXAMPLE]} />
          <p className="text-xs text-text-2">Leads from the chat appear here with an owner’s next step and a due time. The overdue lead is an example.</p>
        </div>
      </div>
    </div>
  )
}
