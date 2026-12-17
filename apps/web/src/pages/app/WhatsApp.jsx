import { useState } from 'react'
import { ConfirmDialog, UsageMeter, useToast } from '../../components/ui/index.js'
import { useWhatsApp, useWhatsAppAssistant } from '../../features/app/api.js'
import { errorMessage } from '../../features/app/errors.js'
import { Card, QueryState } from '../../features/app/parts.jsx'
import { LINK_STATUS_CLASSES, LINK_STATUS_LABELS } from '../../features/admin/labels.js'
import { formatDateTime } from '../../features/leads/labels.js'
import { PageHeader } from '../../layouts/PageHeader.jsx'
import { cx } from '../../lib/cx.js'
import { useTitle } from '../../lib/useTitle.js'

// /app/whatsapp (plan Section 12, step 9): the owner links the business's WhatsApp number by scanning
// a QR code with the business phone, sees whether it is still linked, and chooses who answers.
// Owners only; Deskavo adds the number. The QR code refreshes on its own until the number is linked.

const chip = 'inline-flex rounded-pill px-2.5 py-1 text-xs font-medium'

const ASSISTANT = {
  on: { label: 'The assistant answers', help: 'It answers from your approved FAQs, takes requests and passes the rest to your team as leads.' },
  fallback: { label: 'Your team answers', help: 'The assistant only says the team will reply. Every message is still saved as a lead.' },
}

function LinkSteps({ number }) {
  return (
    <ol className="list-decimal space-y-1 pl-5 text-sm text-text">
      <li>Open WhatsApp on the phone with +{number}.</li>
      <li>Go to Settings, then Linked devices, then Link a device.</li>
      <li>Point the phone at this code.</li>
    </ol>
  )
}

function LinkCard({ n }) {
  const linked = n.linkStatus === 'connected'
  return (
    <Card
      title={n.businessName}
      actions={<span className={cx(chip, LINK_STATUS_CLASSES[n.linkStatus] ?? 'bg-soft-2 text-text-2')}>{LINK_STATUS_LABELS[n.linkStatus] ?? 'Not linked yet'}</span>}
    >
      <p className="font-mono text-sm text-text-2">+{n.phoneNumber}</p>
      {linked ? (
        <div className="mt-4 space-y-2 text-sm text-text">
          <p>Your WhatsApp is linked. Customers who message +{n.phoneNumber} are answered, and their requests appear under Leads.</p>
          {n.linkSeenAt && <p className="text-text-2">Linked since {formatDateTime(n.linkSeenAt)}</p>}
          <p className="text-text-2">To unlink, open WhatsApp on the phone, go to Linked devices and log out of “Deskavo”.</p>
        </div>
      ) : n.qr ? (
        <div className="mt-4 grid items-start gap-4 sm:grid-cols-[auto_1fr]">
          <img
            src={`data:image/svg+xml;utf8,${encodeURIComponent(n.qr.svg)}`}
            alt={`QR code to link WhatsApp for ${n.businessName}`}
            width="220"
            height="220"
            className="rounded-[12px] border border-line-2 bg-white p-2"
          />
          <div className="space-y-3">
            <LinkSteps number={n.phoneNumber} />
            <p className="text-xs text-text-2">The code changes every few seconds; this page keeps it up to date. Use only the phone with this number: another number is refused.</p>
          </div>
        </div>
      ) : (
        <div className="mt-4 space-y-2 text-sm text-text">
          <p role="status">{n.linkStatus === 'needs_relink' ? 'WhatsApp unlinked this number. A new code appears here as soon as the connection restarts.' : 'Waiting for a code to link your WhatsApp. It appears here within a minute once Deskavo starts the connection.'}</p>
          <LinkSteps number={n.phoneNumber} />
        </div>
      )}
    </Card>
  )
}

function SettingsCard({ n }) {
  const change = useWhatsAppAssistant()
  const toast = useToast()
  const [pending, setPending] = useState(null)
  const off = n.assistant === 'off'
  return (
    <Card title="Who answers">
      {off ? (
        <p className="text-sm text-text">Deskavo has turned WhatsApp off for this business. Messages are not answered or saved. Contact Deskavo to turn it back on.</p>
      ) : (
        <fieldset>
          <legend className="sr-only">Who answers WhatsApp for {n.businessName}</legend>
          <div className="space-y-2">
            {Object.entries(ASSISTANT).map(([value, a]) => (
              <label key={value} className={cx('flex cursor-pointer gap-3 rounded-[12px] border p-3', n.assistant === value ? 'border-blue bg-blue-tint' : 'border-line-2 bg-page')}>
                <input
                  type="radio"
                  name={`assistant-${n.businessId}`}
                  value={value}
                  checked={n.assistant === value}
                  onChange={() => setPending(value)}
                  className="mt-1"
                />
                <span>
                  <span className="block text-sm font-medium text-text-strong">{a.label}</span>
                  <span className="block text-sm text-text-2">{a.help}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="mt-4 space-y-2">
        {n.conversationsLimit != null ? (
          <UsageMeter label="WhatsApp conversations this cycle" used={n.conversationsUsed} limit={n.conversationsLimit} unit="chats" />
        ) : (
          <p className="text-sm text-text-2">{n.conversationsUsed} WhatsApp conversations this cycle.</p>
        )}
        <p className="text-sm text-text-2">
          {n.newLeads} new WhatsApp {n.newLeads === 1 ? 'lead' : 'leads'} waiting under Leads.
        </p>
      </div>
      <ConfirmDialog
        open={pending != null}
        onOpenChange={(open) => !open && setPending(null)}
        title={pending ? `${ASSISTANT[pending].label}?` : ''}
        description={pending ? ASSISTANT[pending].help : ''}
        confirmLabel="Change"
        onConfirm={async () => {
          try {
            await change.mutateAsync({ businessId: n.businessId, assistant: pending })
            toast({ title: `${ASSISTANT[pending].label} on WhatsApp`, variant: 'success' })
          } catch (err) {
            toast({ title: errorMessage(err, 'We could not change this. Try again.'), variant: 'error' })
            throw err
          }
        }}
      />
    </Card>
  )
}

export default function WhatsApp() {
  useTitle('WhatsApp')
  const numbers = useWhatsApp()
  return (
    <section aria-labelledby="whatsapp-title" className="space-y-6">
      <PageHeader
        id="whatsapp-title"
        title="WhatsApp"
        eyebrow="Dashboard"
        tint="price-mint"
        description="Link your business WhatsApp so the assistant can answer customers there, and choose who answers."
      />
      <QueryState query={numbers} label="WhatsApp">
        {(data) =>
          data.items.map((n) => (
            <div key={n.businessId} className="grid gap-4 lg:grid-cols-2">
              <LinkCard n={n} />
              <SettingsCard n={n} />
            </div>
          ))
        }
      </QueryState>
    </section>
  )
}
