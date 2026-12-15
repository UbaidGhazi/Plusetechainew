import { useCallback, useEffect, useRef, useState } from 'react'
import { loadConfig, sendMessage, sessionIdFor } from './api.js'
import { ContactForm } from './ContactForm.jsx'

// The chat panel inside the iframe (spec 7, 10). Messages are plain text. The server decides
// every answer and counts every reply; this screen only shows what it says:
//   ok        the approved answer
//   handoff   a person should reply (unknown question, prices, availability; or 10 replies used)
//   fallback  channel off, monthly cap reached or service failure: contact form straight away

const COPY = {
  handoff: "I can't answer that from the approved answers, so a person will follow up. Leave your details below.",
  limit: "That's the most I can answer in one chat. Leave your details and a person will follow up.",
  fallback: "Chat isn't available right now. Leave your details and a person will follow up.",
}
const INTRO = {
  handoff: 'A person will reply; the assistant does not answer prices, availability or advice.',
  limit: 'A person will reply to your question.',
  fallback: 'A person will reply to your question.',
}

let nextId = 0
const message = (from, text) => ({ id: ++nextId, from, text })

export function ChatPanel({ siteKey, onClose }) {
  const [config, setConfig] = useState(null)
  const [messages, setMessages] = useState([])
  const [draft, setDraft] = useState('')
  const [waiting, setWaiting] = useState(false)
  const [form, setForm] = useState(null) // null | 'handoff' | 'limit' | 'fallback'
  const [repliesLeft, setRepliesLeft] = useState(null)
  const [focusKey, setFocusKey] = useState(0)
  const [sessionId] = useState(() => sessionIdFor(siteKey))
  const inputRef = useRef(null)
  const logRef = useRef(null)
  const [lastAsked, setLastAsked] = useState('')

  useEffect(() => {
    let cancelled = false
    loadConfig(siteKey).then((c) => {
      if (cancelled) return
      setConfig(c)
      if (c.failed && !c.notFound) setForm('fallback')
      else if (!c.failed) {
        setMessages([message('assistant', c.greeting)])
        if (c.state !== 'on') setForm('fallback')
      }
    })
    return () => {
      cancelled = true
    }
  }, [siteKey])

  // The loader tells us when the panel opens, so focus lands in the right place.
  const focusCurrent = useCallback(() => {
    if (form) setFocusKey((k) => k + 1)
    else inputRef.current?.focus()
  }, [form])
  useEffect(() => {
    const onMessage = (e) => {
      if (e.source === window.parent && e.data?.type === 'pulse:open') focusCurrent()
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [focusCurrent])

  useEffect(() => {
    const el = logRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, waiting, form])

  async function send(e) {
    e.preventDefault()
    const text = draft.trim()
    if (!text || waiting) return
    setLastAsked(text)
    setDraft('')
    setMessages((m) => [...m, message('visitor', text)])
    setWaiting(true)
    const res = await sendMessage({ siteKey, sessionId, message: text })
    setWaiting(false)
    if (res.failed || res.state === 'fallback') {
      setMessages((m) => [...m, message('assistant', COPY.fallback)])
      setForm('fallback')
      return
    }
    setRepliesLeft(res.repliesLeft)
    if (res.state === 'ok') {
      setMessages((m) => [...m, message('assistant', res.reply)])
      inputRef.current?.focus()
      return
    }
    const kind = res.repliesLeft === 0 ? 'limit' : 'handoff'
    setMessages((m) => [...m, message('assistant', COPY[kind])])
    setForm(kind)
  }

  const backToChat = () => {
    setForm(null)
    setTimeout(() => inputRef.current?.focus(), 0)
  }

  const businessName = config && !config.failed ? config.businessName : 'Chat'

  return (
    <div
      className="flex h-dvh flex-col bg-page text-text"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose()
      }}
    >
      <header className="flex items-center gap-3 bg-dark-1 px-4 py-3 text-white">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-semibold text-white">{businessName}</h1>
          <p className="mt-0.5 text-xs">
            <span className="rounded-pill bg-dark-4 px-2 py-0.5 font-medium text-white">AI assistant</span>
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close chat"
          className="a-colors grid size-11 place-items-center rounded-control text-white hover:bg-dark-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
        >
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>

      <div ref={logRef} className="flex-1 overflow-y-auto">
        {config?.notFound ? (
          <p className="p-4 text-sm text-text-2">Chat is not available on this page.</p>
        ) : (
          <>
            <div role="log" aria-label="Messages" aria-live="polite">
            <ol className="space-y-2 p-4">
              {messages.map((m) => (
                <li key={m.id} className={`a-reveal flex ${m.from === 'visitor' ? 'justify-end' : 'justify-start'}`}>
                  <p
                    className={`max-w-[85%] whitespace-pre-wrap break-words rounded-card px-3 py-2 text-sm ${
                      m.from === 'visitor' ? 'bg-blue text-white' : 'bg-soft-2 text-text'
                    }`}
                  >
                    <span className="sr-only">{m.from === 'visitor' ? 'You: ' : 'AI assistant: '}</span>
                    {/* Every reply carries a visible AI label, not just the header (website review). */}
                    {m.from !== 'visitor' && (
                      <span aria-hidden="true" className="mb-0.5 block text-[11px] font-semibold tracking-wide text-text-2 uppercase">
                        AI
                      </span>
                    )}
                    {m.text}
                  </p>
                </li>
              ))}
            </ol>
            </div>
            {waiting && (
              <p role="status" className="flex items-center gap-1 px-4 pb-2" aria-label="The assistant is typing">
                {[0, 1, 2].map((i) => (
                  <span key={i} aria-hidden="true" className="a-dot size-2 rounded-pill bg-text-2" style={{ animationDelay: `${i * 150}ms` }} />
                ))}
              </p>
            )}
            {form && (
              <div className="border-t border-line-1">
                <ContactForm
                  siteKey={siteKey}
                  businessName={config && !config.failed ? config.businessName : 'The business'}
                  intro={INTRO[form]}
                  initialRequest={lastAsked}
                  focusKey={focusKey}
                  onBack={form === 'handoff' && repliesLeft > 0 ? backToChat : null}
                />
              </div>
            )}
          </>
        )}
      </div>

      {!form && !config?.notFound && (
        <form onSubmit={send} className="flex gap-2 border-t border-line-1 p-3">
          <label htmlFor="chat-input" className="sr-only">
            Your question
          </label>
          <input
            id="chat-input"
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={500}
            autoComplete="off"
            placeholder="Ask a question"
            disabled={!config}
            className="a-colors h-11 min-w-0 flex-1 rounded-control border border-input-line bg-page px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue"
          />
          <button
            type="submit"
            disabled={waiting || !draft.trim() || !config}
            className="a-colors h-11 rounded-control bg-dark-2 px-4 text-sm font-medium text-white hover:bg-dark-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue disabled:opacity-50"
          >
            Send
          </button>
        </form>
      )}
    </div>
  )
}
