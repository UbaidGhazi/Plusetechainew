import { Link } from 'react-router'
import { DataTable, UsageMeter } from '../../components/ui/index.js'
import { useWhatsAppNumbers } from '../../features/admin/api.js'
import { CHANNEL_STATE_LABELS, LINK_STATUS_CLASSES, LINK_STATUS_LABELS, STATE_CLASSES } from '../../features/admin/labels.js'
import { QueryState } from '../../features/app/parts.jsx'
import { formatDateTime } from '../../features/leads/labels.js'
import { PageHeader } from '../../layouts/PageHeader.jsx'
import { cx } from '../../lib/cx.js'
import { useTitle } from '../../lib/useTitle.js'

// /admin/whatsapp (plan Section 12, step 8): every business's WhatsApp number, whether it is linked,
// this cycle's conversations against the cap, and new WhatsApp leads waiting for the team.
// Numbers are added on the business's Channels tab.

const chip = 'inline-flex rounded-pill px-2.5 py-1 text-xs font-medium'

export default function WhatsApp() {
  useTitle('WhatsApp')
  const numbers = useWhatsAppNumbers()

  const columns = [
    {
      key: 'businessName',
      header: 'Business',
      render: (r) => (
        <div>
          <Link to={`/admin/tenants/${r.tenantId}`} className="font-medium text-blue underline-offset-4 hover:underline">
            {r.businessName}
          </Link>
          <p className="text-xs text-text-2">{r.tenantName}</p>
        </div>
      ),
    },
    { key: 'phoneNumber', header: 'Number', render: (r) => <span className="font-mono text-sm">+{r.phoneNumber}</span> },
    {
      key: 'linkStatus',
      header: 'Link',
      render: (r) => (
        <div className="space-y-1">
          <span className={cx(chip, LINK_STATUS_CLASSES[r.linkStatus] ?? 'bg-soft-2 text-text-2')}>{LINK_STATUS_LABELS[r.linkStatus] ?? 'Not linked yet'}</span>
          {r.linkSeenAt && <p className="text-xs text-text-2">Seen {formatDateTime(r.linkSeenAt)}</p>}
        </div>
      ),
    },
    { key: 'state', header: 'Assistant', render: (r) => <span className={cx(chip, STATE_CLASSES[r.state])}>{CHANNEL_STATE_LABELS[r.state]}</span> },
    {
      key: 'conversations',
      header: 'Conversations this cycle',
      render: (r) =>
        r.conversationsLimit != null ? (
          <div className="min-w-44">
            <UsageMeter label={`WhatsApp conversations, ${r.businessName}`} used={r.conversationsUsed} limit={r.conversationsLimit} unit="chats" />
          </div>
        ) : (
          <span className="text-sm">{r.conversationsUsed} (no cap)</span>
        ),
    },
    { key: 'newLeads', header: 'New leads', render: (r) => <span className="font-mono">{r.newLeads}</span> },
    { key: 'leads30Days', header: 'Leads, 30 days', render: (r) => <span className="font-mono">{r.leads30Days}</span> },
    { key: 'lastMessageAt', header: 'Last message', render: (r) => (r.lastMessageAt ? formatDateTime(r.lastMessageAt) : 'None yet') },
  ]

  return (
    <section aria-labelledby="whatsapp-title" className="space-y-6">
      <PageHeader
        id="whatsapp-title"
        title="WhatsApp"
        eyebrow="Admin panel"
        tint="price-mint"
        description="Every business’s WhatsApp number: its link, conversations against the monthly cap, and new leads. Add a number on the business’s Channels tab."
      />
      <QueryState query={numbers} label="WhatsApp numbers">
        {(data) => (
          <DataTable
            caption="WhatsApp numbers"
            columns={columns}
            rows={data.items}
            empty={{ title: 'No WhatsApp numbers yet', message: 'Open a business, go to Channels and add its WhatsApp number.' }}
          />
        )}
      </QueryState>
    </section>
  )
}
