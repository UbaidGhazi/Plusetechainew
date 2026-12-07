import { useState } from 'react'
import {
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorState,
  Field,
  Skeleton,
  StatusBadge,
  STATUSES,
  UsageMeter,
  useToast,
} from '../components/ui/index.js'
import { SampleBanner } from '../features/demos/SampleBanner.jsx'
import { DemoChatPanel } from '../features/demos/DemoChatPanel.jsx'
import { InboxPanel } from '../features/demos/InboxPanel.jsx'
import { LeadTrackerPanel } from '../features/demos/LeadTrackerPanel.jsx'
import { DemoUsageMeter } from '../features/demos/DemoUsageMeter.jsx'
import { BANNERS, BUSINESSES, DEMO_ALLOWANCE, OVERDUE_EXAMPLE, SITE } from '../features/demos/demoData.js'

// Dev-only page (registered only when import.meta.env.DEV). Shows every component in every state.

const SWATCHES = [
  ['page', 'bg-page'], ['soft', 'bg-soft'], ['soft-2', 'bg-soft-2'], ['line-2', 'bg-line-2'],
  ['dark-1', 'bg-dark-1'], ['dark-2', 'bg-dark-2'], ['text-2', 'bg-text-2'], ['blue', 'bg-blue'],
  ['blue-tint', 'bg-blue-tint'], ['mint', 'bg-mint'], ['due-bg', 'bg-due-bg'], ['danger', 'bg-danger'],
]

const LEADS = Array.from({ length: 23 }, (_, i) => ({
  id: `L-${String(1001 + i)}`,
  name: ['Amina Yusuf', 'Ben Carter', 'Chloé Martin', 'Dev Patel', 'Eva Kowalski', 'Femi Ade'][i % 6],
  channel: ['Website', 'Phone', 'WhatsApp'][i % 3],
  status: STATUSES[i % STATUSES.length],
  due: `2026-12-${String((i % 27) + 1).padStart(2, '0')}`,
}))

const COLUMNS = [
  { key: 'id', header: 'ID', sortable: true, className: 'font-mono' },
  { key: 'name', header: 'Name', sortable: true },
  { key: 'channel', header: 'Channel', sortable: true },
  { key: 'status', header: 'Status', render: (row) => <StatusBadge status={row.status} /> },
  { key: 'due', header: 'Due', sortable: true, className: 'font-mono' },
]

const LEAD_FILTER = {
  label: 'Search leads',
  placeholder: 'Name or ID',
  match: (row, q) => row.name.toLowerCase().includes(q) || row.id.toLowerCase().includes(q),
}

const TABLE_STATES = ['Data', 'Loading', 'Empty', 'Error']

export default function Styleguide() {
  const toast = useToast()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [tableState, setTableState] = useState('Data')
  const [email, setEmail] = useState('')
  const [emailError, setEmailError] = useState('')
  const [submits, setSubmits] = useState(0)

  function submitDemo(e) {
    e.preventDefault()
    setSubmits((n) => n + 1)
    setEmailError(/^\S+@\S+\.\S+$/.test(email) ? '' : 'Enter an email address like name@example.com')
  }

  return (
    <main id="main" className="mx-auto max-w-5xl space-y-14 px-4 py-10 md:py-16">
      <header>
        <p className="font-mono text-xs text-text-2">DEV ONLY</p>
        <h1 className="mt-1 text-3xl font-semibold md:text-4xl">Styleguide</h1>
        <p className="mt-2 text-text-2">Pulse theme v2 components in every state.</p>
      </header>

      <Section title="Colour tokens">
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-6">
          {SWATCHES.map(([name, bg]) => (
            <li key={name} className="overflow-hidden rounded-card border border-line-2">
              <div className={`h-12 ${bg}`} />
              <p className="px-2 py-1 font-mono text-xs text-text-2">{name}</p>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Type">
        <p className="font-display text-4xl font-semibold text-text-strong">Display heading</p>
        <p className="text-base">Body text in Inter, 16 px. Secondary text <span className="text-text-2">looks like this</span>.</p>
        <p className="font-mono text-sm">L-1001 · C$1,250.00 · 2026-12-06</p>
        <p><a href="#main" className="text-blue underline-offset-4 hover:underline">A link on white</a></p>
      </Section>

      <Section title="Button">
        <div className="flex flex-wrap gap-3">
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="danger">Danger</Button>
          <Button loading>Saving</Button>
          <Button variant="secondary" loading>Loading</Button>
          <Button disabled>Disabled</Button>
        </div>
      </Section>

      <Section title="Field">
        <form noValidate onSubmit={submitDemo} className="grid gap-4 md:grid-cols-2">
          <Field
            id="sg-email"
            label="Email"
            type="email"
            required
            help="Submit empty to see the error and shake."
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={emailError}
            shakeKey={submits}
          />
          <Field id="sg-name" label="Business name" placeholder="Northside Realty" />
          <Field id="sg-status" label="Status" as="select" defaultValue="New">
            {STATUSES.map((s) => <option key={s}>{s}</option>)}
          </Field>
          <Field id="sg-disabled" label="Plan (locked)" disabled defaultValue="Starter" />
          <Field id="sg-note" label="Note" as="textarea" className="md:col-span-2" help="Up to 2,000 characters." />
          <div>
            <Button type="submit">Submit</Button>
          </div>
        </form>
      </Section>

      <Section title="StatusBadge">
        <div className="flex flex-wrap gap-2">
          {STATUSES.map((s) => <StatusBadge key={s} status={s} />)}
        </div>
      </Section>

      <Section title="UsageMeter">
        <div className="grid gap-4 md:grid-cols-3">
          <UsageMeter label="Chat replies" used={300} limit={1000} />
          <UsageMeter label="Phone minutes" used={80} limit={100} unit="min" />
          <UsageMeter label="Chat replies (capped)" used={1000} limit={1000} />
        </div>
      </Section>

      <Section title="DataTable">
        <div role="group" aria-label="Table state" className="flex flex-wrap gap-2">
          {TABLE_STATES.map((s) => (
            <Button
              key={s}
              variant={tableState === s ? 'primary' : 'secondary'}
              aria-pressed={tableState === s}
              onClick={() => setTableState(s)}
            >
              {s}
            </Button>
          ))}
        </div>
        <DataTable
          caption="Leads"
          columns={COLUMNS}
          rows={tableState === 'Empty' ? [] : LEADS}
          filter={LEAD_FILTER}
          pageSize={8}
          loading={tableState === 'Loading'}
          error={
            tableState === 'Error'
              ? { message: 'Leads could not be loaded.', action: { label: 'Try again', onClick: () => setTableState('Data') } }
              : null
          }
          empty={{
            title: 'No leads yet',
            message: 'New inquiries from your website, phone and WhatsApp appear here.',
            action: { label: 'Add a lead', onClick: () => toast({ title: 'Add lead opens in Section 6' }) },
          }}
        />
      </Section>

      <Section title="ConfirmDialog">
        <Button variant="danger" onClick={() => setDialogOpen(true)}>Turn off WhatsApp</Button>
        <ConfirmDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          title="Turn off WhatsApp for Northside Realty?"
          description="New WhatsApp messages will not create leads until you turn it back on. Other channels keep working."
          confirmLabel="Turn off"
          onConfirm={() =>
            new Promise((resolve) => setTimeout(resolve, 600)).then(() =>
              toast({ variant: 'success', title: 'WhatsApp turned off' }),
            )
          }
        />
      </Section>

      <Section title="Toast">
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" onClick={() => toast({ variant: 'success', title: 'Lead saved' })}>Success toast</Button>
          <Button variant="secondary" onClick={() => toast({ variant: 'error', title: 'Could not save', description: 'Check your connection and try again.' })}>Error toast</Button>
          <Button variant="secondary" onClick={() => toast({ title: 'Export started', description: 'We will email the CSV when it is ready.' })}>Info toast</Button>
        </div>
      </Section>

      <Section title="EmptyState and ErrorState">
        <div className="grid gap-4 md:grid-cols-2">
          <EmptyState title="No activity yet" message="Changes to tenants and channels are listed here." action={{ label: 'Refresh', onClick: () => {} }} />
          <ErrorState message="Usage could not be loaded." action={{ label: 'Try again', onClick: () => {} }} />
        </div>
      </Section>

      <Section title="Skeleton">
        <div aria-busy="true" className="space-y-3 rounded-card border border-line-2 p-4">
          <span className="sr-only">Loading example</span>
          <Skeleton className="h-6 w-1/3" />
          <Skeleton />
          <Skeleton className="h-4 w-5/6" />
        </div>
      </Section>

      <Section title="Demo parts">
        <DemoParts />
      </Section>
    </main>
  )
}

const DEMO_MESSAGES = [
  { id: 1, from: 'assistant', text: 'Hi! I’m the AI assistant for Sample Realty. I answer from approved answers only.' },
  { id: 2, from: 'visitor', text: 'What are your office hours?' },
  { id: 3, from: 'assistant', text: 'The office is open Monday to Friday, 9 am to 5 pm.' },
  { id: 4, from: 'system', text: 'A person will follow up on anything else.' },
]

/** The shared demo pieces (features/demos), each in its filled and empty state. */
function DemoParts() {
  const [messages, setMessages] = useState(DEMO_MESSAGES)
  const lead = { id: 'L-1042', channel: 'Website chat', contact: 'Sample buyer · buyer@example.test', request: 'Viewing: 2-bed on Maple Street', status: 'New', next: 'Agent confirms a time', due: 'Today, 5:00 p.m.' }
  return (
    <div className="space-y-4">
      <SampleBanner>{BANNERS.call}</SampleBanner>
      <div className="grid gap-4 md:grid-cols-2">
        <DemoChatPanel
          title={SITE.name}
          messages={messages}
          typing
          onSend={(text) => setMessages((m) => [...m, { id: m.length + 1, from: 'visitor', text }])}
          className="h-96"
        />
        <DemoChatPanel title="Read-only window" badge={null} messages={[]} className="h-96" />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <InboxPanel businessName={BUSINESSES[0].name} items={[{ id: 1, name: 'Sample caller', number: '+1 555 0100', reason: 'Wants a viewing on Saturday', receivedAt: 'Today, 7:42 p.m.', status: 'New' }]} />
        <InboxPanel businessName={BUSINESSES[1].name} items={[]} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <LeadTrackerPanel leads={[lead, OVERDUE_EXAMPLE]} actions={() => <Button variant="secondary">Book</Button>} />
        <LeadTrackerPanel title="Empty tracker" leads={[]} />
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <DemoUsageMeter used={DEMO_ALLOWANCE.startUsed} businessName="Sample Realty" />
        <DemoUsageMeter used={84} />
        <DemoUsageMeter used={100} />
      </div>
    </div>
  )
}

function Section({ title, children }) {
  return (
    <section className="space-y-4">
      <h2 className="border-b border-line-1 pb-2 text-xl font-semibold">{title}</h2>
      {children}
    </section>
  )
}
