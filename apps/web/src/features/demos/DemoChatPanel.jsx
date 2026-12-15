import { useEffect, useId, useRef, useState } from 'react'
import { cx } from '../../lib/cx.js'

// The message window shared by the demos (spec 7, 10). Messages are always plain text: React
// escapes them, and nothing is rendered as HTML. Senders:
//   visitor    the person trying the demo (right, blue)
//   assistant  the AI, labelled "AI" for screen readers and with a visible badge in the header
//   staff      a person on the business's team (right in the staff view)
//   system     a neutral note, e.g. "Call ended" (centred)

const WHO = { visitor: 'You', assistant: 'AI assistant', staff: 'Staff', customer: 'Customer', auto: 'Automatic message', system: 'Note' }

const BUBBLE = {
  visitor: 'bg-blue text-white',
  customer: 'bg-blue text-white',
  assistant: 'bg-soft-2 text-text',
  staff: 'bg-mint text-booked-ink',
}

/**
 * @param messages  [{ id, from, text }]
 * @param mine      which sender (or list of senders) sits on the right ('visitor' by default)
 * @param bubbles   bubble classes per sender, merged over the defaults
 * @param who       screen-reader names per sender, merged over the defaults
 * @param onSend    (text) => void; leave out for a read-only window
 * @param footer    shown under the messages, e.g. a contact form
 */
export function DemoChatPanel({
  title,
  badge = 'AI assistant',
  messages,
  typing = false,
  typingLabel = 'The assistant is typing',
  onSend,
  mine = 'visitor',
  inputLabel = 'Your message',
  placeholder = 'Type a message',
  maxLength = 500,
  disabled = false,
  inputRef,
  headerActions,
  footer,
  bubbles,
  who,
  className,
  headerClassName = 'bg-dark-1',
  logClassName,
}) {
  const right = Array.isArray(mine) ? mine : [mine]
  const bubble = { ...BUBBLE, ...bubbles }
  const names = { ...WHO, ...who }
  const [draft, setDraft] = useState('')
  const inputId = useId()
  const logRef = useRef(null)

  useEffect(() => {
    const el = logRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, typing, footer])

  const send = (e) => {
    e.preventDefault()
    const text = draft.trim()
    if (!text || disabled) return
    setDraft('')
    onSend(text)
  }

  return (
    <section aria-label={title} className={cx('flex min-h-0 flex-col overflow-hidden rounded-[20px] border-[0.5px] border-line-2 bg-page', className)}>
      <header className={cx('flex items-center gap-3 px-4 py-3 text-white', headerClassName)}>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold text-white">{title}</h2>
          {badge && (
            <p className="mt-0.5 text-xs">
              <span className="rounded-pill bg-dark-4 px-2 py-0.5 font-medium text-white">{badge}</span>
            </p>
          )}
        </div>
        {headerActions}
      </header>

      {/* Focusable so keyboard users can scroll back through the messages. */}
      <div ref={logRef} tabIndex={0} className={cx('min-h-0 flex-1 overflow-y-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue', logClassName)}>
        <div role="log" aria-label={`Messages: ${title}`} aria-live="polite">
          {messages.length === 0 ? (
            <p className="p-4 text-sm text-text-2">No messages yet.</p>
          ) : (
            <ol className="space-y-2 p-4">
              {messages.map((m) =>
                m.from === 'system' ? (
                  <li key={m.id} className="a-reveal text-center text-xs text-text-2">
                    {m.text}
                  </li>
                ) : (
                  <li key={m.id} className={cx('a-reveal flex', right.includes(m.from) ? 'justify-end' : 'justify-start')}>
                    <p className={cx('max-w-[85%] rounded-card px-3 py-2 text-sm whitespace-pre-wrap break-words', bubble[m.from] ?? bubble.assistant)}>
                      <span className="sr-only">{names[m.from] ?? m.from}: </span>
                      {/* Every AI reply carries a visible AI label (website review). */}
                      {m.from === 'assistant' && (
                        <span aria-hidden="true" className="mb-0.5 block text-[11px] font-semibold tracking-wide text-text-2 uppercase">
                          AI
                        </span>
                      )}
                      {m.note && <span aria-hidden="true" className="mb-0.5 block text-[11px] font-medium opacity-75">{m.note}</span>}
                      {m.text}
                    </p>
                  </li>
                ),
              )}
            </ol>
          )}
        </div>
        {typing && (
          <p role="status" aria-label={typingLabel} className="flex items-center gap-1 px-4 pb-3">
            {[0, 1, 2].map((i) => (
              <span key={i} aria-hidden="true" className="a-dot size-2 rounded-pill bg-text-2" style={{ animationDelay: `${i * 150}ms` }} />
            ))}
          </p>
        )}
        {footer && <div className="border-t border-line-1">{footer}</div>}
      </div>

      {onSend && (
        <form onSubmit={send} className="flex gap-2 border-t border-line-1 p-3">
          <label htmlFor={inputId} className="sr-only">
            {inputLabel}
          </label>
          <input
            id={inputId}
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={maxLength}
            autoComplete="off"
            placeholder={placeholder}
            disabled={disabled}
            className="a-colors h-11 min-w-0 flex-1 rounded-control border border-input-line bg-page px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue disabled:bg-soft"
          />
          <button
            type="submit"
            disabled={disabled || !draft.trim()}
            className="a-colors h-11 rounded-control bg-dark-2 px-4 text-sm font-medium text-white hover:bg-dark-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue disabled:opacity-50"
          >
            Send
          </button>
        </form>
      )}
    </section>
  )
}
