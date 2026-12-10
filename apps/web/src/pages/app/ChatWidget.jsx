import { useState } from 'react'
import { UsageMeter } from '../../components/ui/index.js'
import { Button } from '../../components/ui/index.js'
import { useChatWidget } from '../../features/app/api.js'
import { Card, QueryState, StateChip } from '../../features/app/parts.jsx'
import { formatDate } from '../../features/leads/labels.js'
import { PageHeader } from '../../layouts/PageHeader.jsx'
import { useTitle } from '../../lib/useTitle.js'

// /app/chat-widget (web chat plans only): the greeting, the approved FAQs the widget answers from,
// the fallback form, the install code and chat sessions used against the limit. FAQ changes go to
// Deskavo for approval from the business page.

function InstallCode({ siteKey }) {
  const [copied, setCopied] = useState(false)
  const code = `<script src="${window.location.origin}/widget.js" data-site-key="${siteKey}" async></script>`
  return (
    <div>
      <label htmlFor={`code-${siteKey}`} className="text-sm font-semibold text-text-strong">
        Install code
      </label>
      <p className="mt-1 text-sm text-text-2">Paste this into your website, just before &lt;/body&gt;. The site key is public, not a password.</p>
      <textarea id={`code-${siteKey}`} readOnly value={code} rows={3} className="mt-2 w-full rounded-control border border-line-2 bg-soft p-3 font-mono text-xs text-text" />
      <Button
        variant="secondary"
        className="mt-2"
        onClick={async () => {
          await navigator.clipboard?.writeText(code)
          setCopied(true)
        }}
      >
        {copied ? 'Copied' : 'Copy code'}
      </Button>
      <span role="status" className="sr-only">
        {copied ? 'Install code copied' : ''}
      </span>
    </div>
  )
}

export default function ChatWidget() {
  useTitle('Chat widget')
  const widget = useChatWidget()
  return (
    <section aria-labelledby="widget-title" className="space-y-6">
      <PageHeader id="widget-title" title="Chat widget" eyebrow="Dashboard" tint="price-cyan" description="What visitors see on your website. At the session limit, or if the AI is down, visitors get the contact form." />
      <QueryState query={widget} label="the chat widget">
        {(data) =>
          data.items.map((w) => (
            <div key={w.businessId} className="grid gap-4 lg:grid-cols-2">
              <Card title={w.businessName} actions={<StateChip label="Web chat" state={w.state} />}>
                <h3 className="text-sm font-semibold text-text-strong">Greeting</h3>
                <p className="mt-1 rounded-control bg-soft-2 px-3 py-2 text-sm text-text">{w.greeting}</p>
                <div className="mt-4">
                  {w.sessionsLimit != null ? (
                    <UsageMeter label="Chat sessions this cycle" used={w.sessionsUsed} limit={w.sessionsLimit} />
                  ) : (
                    <p className="text-sm text-text-2">No session limit set.</p>
                  )}
                  {w.cycleEnd && <p className="mt-2 text-xs text-text-2">Resets after {formatDate(w.cycleEnd)}. Unused sessions do not carry over.</p>}
                </div>
                <h3 className="mt-4 text-sm font-semibold text-text-strong">Fallback form</h3>
                <p className="mt-1 text-sm text-text-2">
                  <StateChip label="Contact form" state={w.fallback.formState} /> {w.fallback.destination ? `Messages go to ${w.fallback.destination}.` : 'No fallback destination set.'}
                </p>
                <div className="mt-4">{w.siteKey ? <InstallCode siteKey={w.siteKey} /> : <p className="text-sm text-text-2">Deskavo is setting up your install code.</p>}</div>
              </Card>
              <Card title={`Approved FAQs (${w.faqs.length})`}>
                {w.faqs.length ? (
                  <dl className="space-y-3">
                    {w.faqs.map((f) => (
                      <div key={f.question}>
                        <dt className="text-sm font-medium text-text">{f.question}</dt>
                        <dd className="mt-0.5 text-sm text-text-2">{f.answer}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="text-sm text-text-2">No approved FAQs yet. Send yours from the business page.</p>
                )}
              </Card>
            </div>
          ))
        }
      </QueryState>
    </section>
  )
}
