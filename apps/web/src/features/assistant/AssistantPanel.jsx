import { useEffect, useId, useRef, useState } from 'react'
import mark from '../../assets/deskavo-mark.svg'
import teamOne from '../../assets/team-1.webp'
import teamTwo from '../../assets/team-2.webp'
import { cx } from '../../lib/cx.js'
import { canListen, canRecord, listenOnce, record, speak, stopSpeaking } from '../demos/free/speech.js'
import { ASSISTANT_COPY, assistantReply, hearVoice, sendFile } from './assistantEngine.js'

// The Deskavo assistant's chat panel (loaded on first open). Minimal, like a support messenger:
// header with the logo and two team photos, the conversation, and a question box with attach,
// emoji and microphone. A picture, PDF or text file is read once by the server's AI and not saved. A
// spoken question is written down by the server (or by the browser where the server cannot), sent, and
// its answer is read aloud. Messages are plain text. Escape closes the emoji list first, then the panel.

const EMOJI = ['😀', '🙂', '😊', '😅', '🤔', '👍', '👋', '🙏', '🎉', '❤️', '📞', '💬', '📅', '✅', '⭐', '🚀']
const MAX_FILE_BYTES = 5 * 1024 * 1024
const ACCEPT = 'image/png,image/jpeg,image/webp,.pdf,.txt'
const READABLE = new Set(['image/png', 'image/jpeg', 'image/webp', 'application/pdf', 'text/plain'])

const MIC_ERRORS = {
  denied: 'Microphone access was blocked. You can type instead.',
  'no-speech': 'I didn’t catch that. Try again or type.',
  failed: 'The microphone isn’t working here. You can type instead.',
}

const fresh = () => ({ sessionId: crypto.randomUUID(), messages: [{ id: 0, from: 'assistant', text: ASSISTANT_COPY.greeting }] })

function Icon({ d, className = 'size-5' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {d}
    </svg>
  )
}

/** A team member's photo in the header. Decorative: the header names Deskavo. */
function Photo({ src }) {
  return <img src={src} alt="" aria-hidden="true" width="112" height="112" className="size-9 rounded-pill bg-soft-2 object-cover ring-2 ring-page" />
}

const iconButton = 'a-colors grid size-11 place-items-center rounded-pill text-text-2 hover:bg-soft hover:text-text-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue disabled:opacity-40'

export default function AssistantPanel({ id, onClose, getReply = assistantReply, getFileReply = sendFile, hear = hearVoice, replyDelay = 300 }) {
  const [chat, setChat] = useState(fresh)
  const [text, setText] = useState('')
  const [typing, setTyping] = useState(false)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [notice, setNotice] = useState(true)
  const [listening, setListening] = useState(false)
  const [hearing, setHearing] = useState(false) // a recording is being turned into words
  const [micError, setMicError] = useState('')
  const [serverHears, setServerHears] = useState(true) // false once the server could not: the browser listens instead
  const nextId = useRef(1)
  const input = useRef(null)
  const fileInput = useRef(null)
  const log = useRef(null)
  const stopListening = useRef(null)
  const urls = useRef([])
  const live = useRef(chat.sessionId) // the chat a pending reply belongs to
  const titleId = useId()
  const emojiId = useId()
  const menuId = useId()
  const micNoteId = useId()

  const add = (message) => setChat((c) => ({ ...c, messages: [...c.messages, { id: nextId.current++, ...message }] }))

  useEffect(() => {
    input.current?.focus()
    const held = urls.current
    return () => {
      stopListening.current?.(true)
      stopSpeaking()
      held.forEach((u) => URL.revokeObjectURL(u))
    }
  }, [])

  // Keep the newest message in view.
  useEffect(() => {
    const el = log.current
    if (el) el.scrollTop = el.scrollHeight
  }, [chat.messages.length, typing])

  // Escape: the emoji list or menu first, then the panel.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      if (emojiOpen || menuOpen) {
        setEmojiOpen(false)
        setMenuOpen(false)
        input.current?.focus()
      } else onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [emojiOpen, menuOpen, onClose])

  /** spoken: the language of a spoken question; its answer is read aloud. */
  async function send(e, said, spoken = null) {
    e?.preventDefault()
    const message = (said ?? text).trim()
    if (!message || typing) return
    if (!said) setText('')
    setEmojiOpen(false)
    stopSpeaking()
    add({ from: 'visitor', text: message })
    const reply = await answer(() => getReply(message, { sessionId: chat.sessionId, delay: replyDelay }))
    if (reply && spoken) speak(reply.text, undefined, spoken === 'fr' ? 'fr-CA' : 'en-US')
  }

  /** Shows the reply that `ask` brings; null when the visitor started a new chat meanwhile. */
  async function answer(ask) {
    setTyping(true)
    let reply
    try {
      reply = await ask()
    } catch {
      reply = { kind: 'handoff', text: ASSISTANT_COPY.handoff }
    }
    if (live.current !== chat.sessionId) return null // the visitor started a new chat meanwhile
    setTyping(false)
    add({ from: 'assistant', text: reply.text, action: reply.action, link: reply.link, offer: reply.offer })
    input.current?.focus()
    return reply
  }

  function attach(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || typing) return
    if (!READABLE.has(file.type)) {
      add({ from: 'assistant', text: 'I can read pictures (PNG, JPG, WebP), PDFs and text files. Please pick one of those.' })
      return
    }
    if (file.size > MAX_FILE_BYTES) {
      add({ from: 'assistant', text: 'That file is over 5 MB. Please pick a smaller one.' })
      return
    }
    let preview = null
    if (file.type.startsWith('image/')) {
      preview = URL.createObjectURL(file)
      urls.current.push(preview)
    }
    add({ from: 'visitor', file: { name: file.name, preview } })
    answer(() => getFileReply(file, { sessionId: chat.sessionId }))
  }

  function addEmoji(emoji) {
    const el = input.current
    const start = el?.selectionStart ?? text.length
    const end = el?.selectionEnd ?? text.length
    setText(text.slice(0, start) + emoji + text.slice(end))
    setEmojiOpen(false)
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(start + emoji.length, start + emoji.length)
    })
  }

  function toggleMic() {
    if (listening) {
      stopListening.current?.()
      return
    }
    if (typing || hearing) return
    setMicError('')
    stopSpeaking()
    setListening(true)
    if (serverHears && canRecord()) {
      const done = () => {
        setListening(false)
        stopListening.current = null
      }
      stopListening.current = record({
        onAudio: async (audio) => {
          done()
          setHearing(true)
          try {
            const { text: words, language } = await hear(audio)
            if (live.current !== chat.sessionId) return
            if (words) send(null, words, language)
            else setMicError(MIC_ERRORS['no-speech'])
          } catch {
            setServerHears(false)
            setMicError(canListen() ? 'That didn’t come through. Please tap the microphone and say it again.' : MIC_ERRORS.failed)
          } finally {
            setHearing(false)
          }
        },
        onError: (why) => {
          done()
          setMicError(MIC_ERRORS[why])
        },
      })
      return
    }
    stopListening.current = listenOnce({
      onText: (words) => setText((t) => (t ? `${t} ${words}` : words)),
      onError: (why) => setMicError(MIC_ERRORS[why]),
      onEnd: () => {
        setListening(false)
        stopListening.current = null
        input.current?.focus()
      },
    })
  }

  function restart() {
    setMenuOpen(false)
    stopListening.current?.(true)
    setListening(false)
    stopSpeaking()
    setTyping(false)
    setText('')
    const next = fresh()
    live.current = next.sessionId
    setChat(next)
    input.current?.focus()
  }

  const recording = serverHears && canRecord()
  const mic = recording || canListen()

  return (
    <div id={id} role="dialog" aria-labelledby={titleId} className="assistant-panel a-dialog fixed inset-0 z-40 flex flex-col overflow-hidden bg-page sm:inset-auto sm:right-6 sm:bottom-24 sm:h-[min(40rem,calc(100dvh-8rem))] sm:w-[25rem] sm:rounded-[28px]">
      {/* Header */}
      <div className="relative flex items-center gap-1 border-b border-line-1 px-2 py-2.5">
        <button type="button" onClick={onClose} aria-label="Back to the page" className={iconButton}>
          <Icon d={<path d="M15 5l-7 7 7 7" />} />
        </button>
        <span className="flex shrink-0 -space-x-3" aria-hidden="true">
          <span className="grid size-9 place-items-center rounded-pill bg-soft-2 ring-2 ring-page">
            <img src={mark} alt="" width="46" height="56" className="h-5 w-auto" />
          </span>
          <Photo src={teamOne} />
          <Photo src={teamTwo} />
        </span>
        <div className="ml-1.5 min-w-0 flex-1">
          <h2 id={titleId} className="text-[0.9375rem] leading-tight font-semibold text-text-strong">
            {ASSISTANT_COPY.name}
          </h2>
          <p className="mt-0.5 flex items-center gap-1 truncate text-[0.8125rem] text-text-2">
            <Icon className="size-3.5 shrink-0" d={<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>} />
            {ASSISTANT_COPY.status}
          </p>
        </div>
        <button type="button" onClick={() => setMenuOpen((o) => !o)} aria-label="More options" aria-expanded={menuOpen} aria-controls={menuOpen ? menuId : undefined} className={iconButton}>
          <Icon d={<><circle cx="5" cy="12" r="1" fill="currentColor" /><circle cx="12" cy="12" r="1" fill="currentColor" /><circle cx="19" cy="12" r="1" fill="currentColor" /></>} />
        </button>
        <button type="button" onClick={onClose} aria-label="Close chat" className={iconButton}>
          <Icon d={<path d="M6 6l12 12M18 6L6 18" />} />
        </button>
        {menuOpen && (
          <div id={menuId} className="absolute top-14 right-14 z-10 rounded-[14px] border-[0.5px] border-line-2 bg-page p-1 shadow-[0_12px_30px_-12px_rgb(16_17_18/0.35)]">
            <button type="button" onClick={restart} className="a-colors min-h-11 w-full rounded-control px-3 text-left text-sm text-text-strong hover:bg-soft focus-visible:outline-2 focus-visible:outline-blue">
              Start a new chat
            </button>
          </div>
        )}
      </div>

      {/* Conversation */}
      <div ref={log} role="log" aria-live="polite" aria-label="Conversation" className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
        <p className="text-center text-sm text-text-2">{ASSISTANT_COPY.intro}</p>
        {chat.messages.map((m) =>
          m.from === 'visitor' ? (
            <div key={m.id} className="flex justify-end">
              {m.file ? (
                <div className="max-w-[80%] overflow-hidden rounded-[20px] border-[0.5px] border-line-2 bg-page">
                  {m.file.preview && <img src={m.file.preview} alt={`Attached picture: ${m.file.name}`} className="max-h-48 w-full object-cover" />}
                  <p className="flex items-center gap-2 px-3.5 py-2.5 text-sm text-text-strong">
                    <Icon className="size-4 shrink-0 text-text-2" d={<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5" />} />
                    <span className="truncate">{m.file.name}</span>
                    <span className="sr-only">(attached)</span>
                  </p>
                </div>
              ) : (
                <p className="max-w-[80%] rounded-[20px] bg-navy px-4 py-2.5 text-[0.9375rem] leading-relaxed whitespace-pre-wrap text-white">{m.text}</p>
              )}
            </div>
          ) : (
            <div key={m.id} className="max-w-[88%]">
              <div className="rounded-[20px] bg-soft-2 px-4 py-3 text-[0.9375rem] leading-relaxed whitespace-pre-line text-text-strong">
                <p>{m.text}</p>
                {m.link && m.link.href !== m.action?.href && (
                  <a href={m.link.href} onClick={onClose} className="mt-1 flex min-h-11 items-center text-sm font-medium text-text-strong underline underline-offset-2 hover:text-violet focus-visible:outline-2 focus-visible:outline-blue">
                    Read more: {m.link.title}
                  </a>
                )}
                {m.action?.say && (
                  <button type="button" onClick={() => send(null, m.action.say)} disabled={typing} className="a-colors mt-3 flex min-h-11 items-center gap-1.5 rounded-pill bg-navy px-4 text-sm font-medium text-white hover:bg-violet focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue disabled:opacity-60">
                    {m.action.label}
                    <Icon className="size-4" d={<path d="M5 12h14M13 6l6 6-6 6" />} />
                  </button>
                )}
                {m.action?.href && (
                  <a href={m.action.href} onClick={onClose} className="a-colors mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-pill bg-navy px-4 text-sm font-medium text-white hover:bg-violet focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue">
                    {m.action.label}
                    <Icon className="size-4" d={<path d="M5 12h14M13 6l6 6-6 6" />} />
                  </a>
                )}
                {m.offer && (
                  <div className="mt-3">
                    <p>{m.offer.text}</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {m.offer.buttons.map((b, i) => (
                        <button
                          key={b.say}
                          type="button"
                          onClick={() => send(null, b.say)}
                          disabled={typing}
                          className={`a-colors flex min-h-11 items-center rounded-pill px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue disabled:opacity-60 ${i === 0 ? 'bg-navy text-white hover:bg-violet' : 'border border-navy bg-white text-navy hover:border-violet hover:text-violet'}`}
                        >
                          {b.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              <p className="mt-1.5 px-1 text-xs text-text-2">
                {ASSISTANT_COPY.author} · Just now
              </p>
            </div>
          ),
        )}
        {typing && (
          <p className="inline-flex gap-1 rounded-[20px] bg-soft-2 px-4 py-3.5" role="status" aria-label="The assistant is typing">
            {[0, 1, 2].map((i) => (
              <span key={i} className="a-dot size-1.5 rounded-pill bg-text-2" style={{ animationDelay: `${i * 0.15}s` }} />
            ))}
          </p>
        )}
      </div>

      {/* Question box */}
      <div className="space-y-3 px-4 pb-4">
        <form onSubmit={send} className="relative rounded-[20px] border-[0.5px] border-line-3 bg-page focus-within:border-blue focus-within:shadow-[0_0_0_3px_rgb(38_109_240/0.12)]">
          <label htmlFor={`${titleId}-q`} className="sr-only">
            Your question
          </label>
          <textarea
            id={`${titleId}-q`}
            ref={input}
            rows={1}
            value={text}
            maxLength={500}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                send()
              }
            }}
            placeholder="Ask a question…"
            aria-describedby={listening ? micNoteId : undefined}
            className="block max-h-32 min-h-14 w-full resize-none bg-transparent px-4 pt-4 pb-1 text-base text-text-strong placeholder:text-text-2 focus:outline-none"
          />
          <div className="flex items-center gap-0.5 px-2 pb-2">
            <button type="button" onClick={() => fileInput.current?.click()} disabled={typing} aria-label="Attach a document or picture" className={iconButton}>
              <Icon d={<path d="M20 11.5l-7.8 7.8a5 5 0 0 1-7-7L13 4.5a3.3 3.3 0 0 1 4.7 4.7l-7.8 7.8a1.7 1.7 0 0 1-2.4-2.4l7.2-7.2" />} />
            </button>
            <input ref={fileInput} type="file" accept={ACCEPT} onChange={attach} className="sr-only" tabIndex={-1} aria-hidden="true" />
            <button type="button" onClick={() => setEmojiOpen((o) => !o)} aria-label="Add an emoji" aria-expanded={emojiOpen} aria-controls={emojiOpen ? emojiId : undefined} className={iconButton}>
              <Icon d={<><circle cx="12" cy="12" r="9" /><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0" /><circle cx="9" cy="10" r=".8" fill="currentColor" /><circle cx="15" cy="10" r=".8" fill="currentColor" /></>} />
            </button>
            {mic && (
              <button type="button" onClick={toggleMic} disabled={!listening && (typing || hearing)} aria-label={listening ? 'Stop listening' : 'Speak your question'} aria-pressed={listening} className={cx(iconButton, listening && 'bg-blue-tint text-blue-ink')}>
                <Icon d={<><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></>} />
              </button>
            )}
            <button type="submit" disabled={!text.trim() || typing} aria-label="Send" className="a-colors ml-auto grid size-11 place-items-center rounded-pill bg-navy text-white hover:bg-violet focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue disabled:bg-line-2 disabled:text-text-2">
              <Icon className="size-4" d={<path d="M12 19V5M6 11l6-6 6 6" />} />
            </button>
          </div>
          {emojiOpen && (
            <div id={emojiId} role="group" aria-label="Emoji" className="absolute bottom-full left-2 mb-2 grid grid-cols-6 gap-0.5 rounded-[16px] sm:grid-cols-8 border-[0.5px] border-line-2 bg-page p-1.5 shadow-[0_12px_30px_-12px_rgb(16_17_18/0.35)]">
              {EMOJI.map((em) => (
                <button key={em} type="button" onClick={() => addEmoji(em)} aria-label={`Add ${em}`} className="a-colors grid size-11 place-items-center rounded-control text-lg hover:bg-soft focus-visible:outline-2 focus-visible:outline-blue">
                  {em}
                </button>
              ))}
            </div>
          )}
        </form>
        {listening && (
          <p id={micNoteId} className="px-1 text-xs text-text-2">
            {recording ? 'Listening… tap the microphone again when you are done.' : `Listening… ${ASSISTANT_COPY.mic}`}
          </p>
        )}
        {hearing && (
          <p role="status" className="px-1 text-xs text-text-2">
            Writing down what you said…
          </p>
        )}
        {micError && (
          <p role="status" className="px-1 text-xs text-text-2">
            {micError}
          </p>
        )}
        {notice && (
          <div className="flex items-start gap-3 rounded-[16px] bg-soft-2 px-4 py-3 text-sm leading-relaxed text-text-2">
            <p className="flex-1">
              {ASSISTANT_COPY.privacy}{' '}
              <a href="/trust#your-data" onClick={onClose} className="text-text-strong underline underline-offset-2">
                Privacy
              </a>
              .
            </p>
            <button type="button" onClick={() => setNotice(false)} aria-label="Dismiss the privacy note" className="-m-3 grid size-11 shrink-0 place-items-center rounded-pill hover:bg-line-1 focus-visible:outline-2 focus-visible:outline-blue">
              <Icon className="size-4" d={<path d="M6 6l12 12M18 6L6 18" />} />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
