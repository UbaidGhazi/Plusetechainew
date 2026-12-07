import { useEffect, useId, useReducer, useState } from 'react'
import { clickToChatLink } from '@pulse/shared'
import { buttonClasses } from '../../../components/ui/buttonStyles.js'
import { cx } from '../../../lib/cx.js'
import { DemoChatPanel } from '../DemoChatPanel.jsx'
import { LeadTrackerPanel } from '../LeadTrackerPanel.jsx'
import { SampleBanner } from '../SampleBanner.jsx'
import { BANNERS, OVERDUE_EXAMPLE, WHATSAPP } from '../demoData.js'
import { HOURS, customerMessages, initialState, reducer } from './whatsappDemo.js'

// /solutions/whatsapp-lead-desk/demo. Left: the customer's phone. Right: the staff view, where a
// person picks a saved reply, edits it and sends it, labels the chat, and is the only one who can
// mark a booking. Nothing is sent to WhatsApp; there is no WhatsApp API.

const PHONE_BUBBLES = { customer: 'wa-out', staff: 'wa-in', auto: 'wa-in' }
const STAFF_BUBBLES = { customer: 'wa-in', staff: 'wa-out', auto: 'wa-auto' }
const WHO = { staff: 'Sample Realty staff', auto: 'Automatic message' }
const OLD_LEAD = { ...OVERDUE_EXAMPLE, id: 'L-2044', channel: 'WhatsApp', contact: 'Sample seller · +1 555 0177', request: 'Wants to talk about selling a condo' }
const SAMPLE_LINK = clickToChatLink(WHATSAPP.number, { text: 'Hi, I’m interested in a listing' })
const small = 'min-h-11'

export default function WhatsAppDemo() {
  const [state, dispatch] = useReducer(reducer, undefined, () => initialState('open'))
  const [picked, setPicked] = useState(null)
  const [reply, setReply] = useState('')
  const replyId = useId()

  const pick = (r) => {
    setPicked(r.shortcut)
    setReply(r.text)
  }
  const sendReply = (e) => {
    e.preventDefault()
    dispatch({ type: 'staff', text: reply })
    setReply('')
    setPicked(null)
  }
  const book = () => {
    dispatch({ type: 'book' })
    pick(WHATSAPP.savedReplies.find((r) => r.shortcut === '/confirm'))
  }
  const reset = () => {
    dispatch({ type: 'reset' })
    setReply('')
    setPicked(null)
  }

  const hasChat = Boolean(state.lead)

  return (
    <div className="space-y-6">
      <SampleBanner>{BANNERS.whatsapp}</SampleBanner>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <fieldset className="flex flex-wrap items-center gap-2">
          <legend className="sr-only">Time of day</legend>
          {Object.entries(HOURS).map(([key, h]) => (
            <label
              key={key}
              className={cx(
                'a-colors inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-pill border px-4 text-sm font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-blue',
                state.hours === key ? 'border-dark-1 bg-dark-1 text-white' : 'border-line-3 bg-page text-text hover:bg-soft',
              )}
            >
              <input type="radio" name="hours" value={key} checked={state.hours === key} onChange={() => dispatch({ type: 'hours', hours: key })} className="sr-only" />
              {h.label} <span className="font-mono text-xs opacity-80">{h.time}</span>
            </label>
          ))}
        </fieldset>
        <button type="button" onClick={reset} className={buttonClasses({ variant: 'secondary', className: small })}>
          Reset demo
        </button>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:items-start">
        {/* Customer side */}
        <section aria-labelledby="customer-title" className="space-y-3">
          <h2 id="customer-title" className="text-lg font-semibold">Customer’s phone</h2>
          <div className="wa-phone mx-auto h-[34rem] w-full max-w-sm overflow-hidden">
            <DemoChatPanel
              title={WHATSAPP.business}
              badge="Business account"
              messages={customerMessages(state.messages)}
              mine="customer"
              bubbles={PHONE_BUBBLES}
              who={WHO}
              onSend={(text) => dispatch({ type: 'customer', text })}
              inputLabel="Message as the customer"
              placeholder="Message"
              headerClassName="wa-head"
              logClassName="wa-wall"
              className="h-full rounded-none border-0"
            />
          </div>
          <div>
            <p id="samples-label" className="text-sm text-text-2">Or send a sample message:</p>
            <ul aria-labelledby="samples-label" className="mt-2 flex flex-wrap gap-2">
              {WHATSAPP.customerSamples.map((s) => (
                <li key={s}>
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'customer', text: s })}
                    className="a-colors min-h-11 rounded-pill border border-line-3 bg-page px-3.5 text-left text-sm text-text hover:bg-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue"
                  >
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Staff side */}
        <section aria-labelledby="staff-title" className="space-y-4 rounded-[24px] border-[0.5px] border-line-2 bg-soft p-4 md:p-6">
          <div>
            <h2 id="staff-title" className="text-lg font-semibold">Staff view · Sample Agent</h2>
            <p className="mt-1 text-sm text-text-2">Staff reply and follow up. This is not a WhatsApp chatbot.</p>
          </div>

          <div className="rounded-[16px] border-[0.5px] border-line-2 bg-page p-4">
            <p className="text-sm font-semibold text-text-strong">
              Automatic message now: {state.hours === 'open' ? 'Greeting' : 'Away message'}
            </p>
            <p className="mt-1 text-sm text-text-2">{state.hours === 'open' ? WHATSAPP.greeting : WHATSAPP.away}</p>
            <p className="mt-2 text-xs text-text-2">WhatsApp Business sends this on a new chat. It is set up once and never answers questions.</p>
          </div>

          <DemoChatPanel
            title="Chat with Sample customer"
            badge={null}
            messages={state.messages}
            mine={['staff', 'auto']}
            bubbles={STAFF_BUBBLES}
            who={WHO}
            headerClassName="wa-head"
            logClassName="wa-wall"
            className="h-72"
          />

          <form onSubmit={sendReply} className="space-y-3 rounded-[16px] border-[0.5px] border-line-2 bg-page p-4">
            <fieldset>
              <legend className="text-sm font-semibold text-text-strong">Saved replies</legend>
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {WHATSAPP.savedReplies.map((r) => (
                  <li key={r.shortcut}>
                    <button
                      type="button"
                      aria-pressed={picked === r.shortcut}
                      onClick={() => pick(r)}
                      className={cx(
                        'a-colors flex min-h-11 w-full items-center gap-2 rounded-[10px] border px-3 py-2 text-left text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue',
                        picked === r.shortcut ? 'border-dark-1 bg-dark-1 text-white' : 'border-line-3 bg-page text-text hover:bg-soft',
                      )}
                    >
                      <span className="font-mono text-xs opacity-80">{r.shortcut}</span> {r.title}
                    </button>
                  </li>
                ))}
              </ul>
            </fieldset>
            <div>
              <label htmlFor={replyId} className="text-sm font-medium text-text">
                Reply (edit before sending)
              </label>
              <textarea
                id={replyId}
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                rows={4}
                maxLength={1000}
                placeholder={hasChat ? 'Pick a saved reply or type your own' : 'Waiting for the customer to write first'}
                className="a-colors mt-1.5 block w-full rounded-control border border-input-line bg-page px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" disabled={!hasChat || !reply.trim()} className={buttonClasses({ className: small })}>
                Send as staff
              </button>
              {!hasChat && <p className="text-sm text-text-2">Send a message from the customer’s phone first.</p>}
            </div>
          </form>

          <fieldset className="rounded-[16px] border-[0.5px] border-line-2 bg-page p-4">
            <legend className="float-left text-sm font-semibold text-text-strong">Chat labels</legend>
            <ul className="clear-left pt-3 flex flex-wrap gap-2">
              {WHATSAPP.labels.map((label) => (
                <li key={label}>
                  <button
                    type="button"
                    aria-pressed={state.labels.includes(label)}
                    disabled={!hasChat}
                    onClick={() => dispatch({ type: 'label', label })}
                    className={cx(
                      'a-colors min-h-11 rounded-pill border px-3.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue disabled:opacity-50',
                      state.labels.includes(label) ? 'border-assigned-ink bg-assigned-bg font-medium text-assigned-ink' : 'border-line-3 bg-page text-text hover:bg-soft',
                    )}
                  >
                    {state.labels.includes(label) && <span aria-hidden="true">✓ </span>}
                    {label}
                  </button>
                </li>
              ))}
            </ul>
          </fieldset>

          <LeadTrackerPanel
            leads={state.lead ? [state.lead, OLD_LEAD] : [OLD_LEAD]}
            actions={(lead) =>
              lead.id === state.lead?.id && (
                <button
                  type="button"
                  onClick={book}
                  disabled={lead.status === 'Booked'}
                  aria-label={lead.status === 'Booked' ? 'Booked' : `Book: mark ${lead.id} as booked`}
                  className={buttonClasses({ className: small })}
                >
                  {lead.status === 'Booked' ? 'Booked' : 'Book'}
                </button>
              )
            }
          />
          <p className="text-xs text-text-2">Only staff can book. The agent confirms a time with the customer first, then presses Book.</p>
        </section>
      </div>

      <ClickToChat />
    </div>
  )
}

/** The click-to-chat link and its QR code, made in the browser. The number is a placeholder. */
function ClickToChat() {
  const [qr, setQr] = useState({ state: 'loading' })

  useEffect(() => {
    let live = true
    import('qrcode')
      .then((QR) => QR.toString(SAMPLE_LINK, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }))
      .then((svg) => live && setQr({ state: 'ok', src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` }))
      .catch(() => live && setQr({ state: 'error' }))
    return () => {
      live = false
    }
  }, [])

  return (
    <section aria-labelledby="link-title" className="grid gap-6 rounded-[24px] border-[0.5px] border-line-2 bg-page p-5 md:grid-cols-[1fr_auto] md:items-center md:p-8">
      <div className="min-w-0">
        <h2 id="link-title" className="text-2xl font-semibold tracking-[-0.02em]">Click-to-chat link and QR code</h2>
        <p className="mt-2 text-text-2">Put the link on your website and the QR code on signs or print. Both open a chat with your business, with a first message filled in.</p>
        <label htmlFor="wa-link" className="mt-5 block text-sm font-medium text-text">
          Sample link
        </label>
        <input
          id="wa-link"
          readOnly
          value={SAMPLE_LINK}
          onFocus={(e) => e.target.select()}
          className="mt-1.5 block h-11 w-full rounded-control border border-input-line bg-soft px-3 font-mono text-sm text-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue"
        />
        <p className="mt-2 text-xs text-text-2">Sample number placeholder ({WHATSAPP.number}). The QR code is made in your browser; nothing is sent anywhere.</p>
      </div>
      <div className="mx-auto grid size-44 place-items-center rounded-[16px] border-[0.5px] border-line-2 bg-page p-2">
        {qr.state === 'ok' && <img src={qr.src} alt="QR code for the sample click-to-chat link" className="size-full" />}
        {qr.state === 'loading' && <p role="status" className="text-sm text-text-2">Making QR code…</p>}
        {qr.state === 'error' && <p role="alert" className="text-center text-sm text-text-2">QR code unavailable. Use the link instead.</p>}
      </div>
    </section>
  )
}
