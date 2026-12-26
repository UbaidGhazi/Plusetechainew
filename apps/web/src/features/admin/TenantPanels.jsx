import { useState } from 'react'
import { useFieldArray, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { CHANNEL_STATES, INVOICE_STATUSES, INVOICE_STATUS_LABELS, MAX_FAQS, faqSetSchema, formatCad, routingSchema } from '@pulse/shared'
import { Button, ConfirmDialog, EmptyState, ErrorState, Field, Skeleton, useToast } from '../../components/ui/index.js'
import { ApiError } from '../../lib/apiClient.js'
import { cx } from '../../lib/cx.js'
import { formatDate, formatDateTime } from '../leads/labels.js'
import { useAddWhatsApp, useBillingStatus, useFaqs, usePublishFaqs, useTenantStatus, useUpdateBusiness, useUpdateChannel, useUpdateRouting, useUsage } from './api.js'
import { FormDialog } from '../app/parts.jsx'
import {
  CHANNEL_KIND_LABELS,
  CHANNEL_STATE_HELP,
  CHANNEL_STATE_LABELS,
  LINK_STATUS_CLASSES,
  LINK_STATUS_LABELS,
  STATE_CLASSES,
  TENANT_STATUS_LABELS,
  TIME_ZONES,
  planName,
  zoneLabel,
} from './labels.js'
import { UsageCards } from './UsageCards.jsx'

// The five tabs of /admin/tenants/:id (spec 12). Routing, channel and account-status changes
// ask for confirmation first; every change is written to the activity log by the API.

const DAYS = [
  ['mon', 'Monday'],
  ['tue', 'Tuesday'],
  ['wed', 'Wednesday'],
  ['thu', 'Thursday'],
  ['fri', 'Friday'],
  ['sat', 'Saturday'],
  ['sun', 'Sunday'],
]

const errorMessage = (err, fallback) => (err instanceof ApiError && err.status < 500 ? err.message : fallback)

function BusinessCard({ business, children }) {
  return (
    <section aria-labelledby={`b-${business.id}`} className="space-y-4 rounded-card border border-line-1 bg-page p-4 sm:p-5">
      <h2 id={`b-${business.id}`} className="font-display text-lg font-semibold text-text-strong">
        {business.name}
      </h2>
      {children}
    </section>
  )
}

// ---------- Profile: name, time zone, hours, approved FAQs ----------

const toHoursForm = (hours = {}) =>
  Object.fromEntries(DAYS.map(([d]) => [d, hours[d] ? { open: true, from: hours[d].open, to: hours[d].close } : { open: false, from: '09:00', to: '17:00' }]))
const fromHoursForm = (form) => Object.fromEntries(DAYS.map(([d]) => [d, form[d].open ? { open: form[d].from, close: form[d].to } : null]))

function ProfileForm({ business, tenantId }) {
  const update = useUpdateBusiness(tenantId)
  const toast = useToast()
  const form = useForm({ defaultValues: { name: business.name, timeZone: business.timeZone, hours: toHoursForm(business.hours) } })
  const hours = useWatch({ control: form.control, name: 'hours' })
  const { errors, isSubmitting } = form.formState

  const submit = form.handleSubmit(async (v) => {
    try {
      await update.mutateAsync({ id: business.id, name: v.name, timeZone: v.timeZone, hours: fromHoursForm(v.hours) })
      toast({ title: 'Profile saved', variant: 'success' })
    } catch (err) {
      const fields = err instanceof ApiError ? err.body?.error?.fieldErrors : null
      if (fields?.name) form.setError('name', { message: fields.name[0] }, { shouldFocus: true })
      else toast({ title: errorMessage(err, 'We could not save the profile. Try again.'), variant: 'error' })
    }
  })

  const zones = TIME_ZONES.includes(business.timeZone) ? TIME_ZONES : [business.timeZone, ...TIME_ZONES]
  return (
    <form noValidate onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={`name-${business.id}`} label="Business name" error={errors.name?.message} {...form.register('name', { required: 'Enter the business name.' })} />
        <Field id={`tz-${business.id}`} as="select" label="Time zone" {...form.register('timeZone')}>
          {zones.map((tz) => (
            <option key={tz} value={tz}>
              {zoneLabel(tz)}
            </option>
          ))}
        </Field>
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-text">Opening hours</legend>
        <ul className="space-y-2">
          {DAYS.map(([d, label]) => (
            <li key={d} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <label className="flex min-h-11 w-32 items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-blue focus:outline-2 focus:outline-offset-2 focus:outline-blue" {...form.register(`hours.${d}.open`)} />
                {label}
              </label>
              {hours?.[d]?.open ? (
                <span className="flex items-center gap-2">
                  <label className="sr-only" htmlFor={`${business.id}-${d}-from`}>
                    {label} opens
                  </label>
                  <input id={`${business.id}-${d}-from`} type="time" className="h-10 rounded-control border border-input-line px-2 text-sm focus:outline-2 focus:outline-offset-1 focus:outline-blue" {...form.register(`hours.${d}.from`)} />
                  <span aria-hidden="true">–</span>
                  <label className="sr-only" htmlFor={`${business.id}-${d}-to`}>
                    {label} closes
                  </label>
                  <input id={`${business.id}-${d}-to`} type="time" className="h-10 rounded-control border border-input-line px-2 text-sm focus:outline-2 focus:outline-offset-1 focus:outline-blue" {...form.register(`hours.${d}.to`)} />
                </span>
              ) : (
                <span className="text-sm text-text-2">Closed</span>
              )}
            </li>
          ))}
        </ul>
      </fieldset>
      <Button type="submit" loading={isSubmitting}>
        Save profile
      </Button>
    </form>
  )
}

function FaqEditor({ businessId }) {
  const faqs = useFaqs(businessId)
  if (faqs.isPending) return <Skeleton className="h-24" />
  if (faqs.isError) return <ErrorState title="We could not load the FAQs" action={{ label: 'Try again', onClick: () => faqs.refetch() }} />
  return <FaqForm key={faqs.data.live?.version ?? 0} businessId={businessId} data={faqs.data} />
}

function FaqForm({ businessId, data }) {
  const publish = usePublishFaqs(businessId)
  const toast = useToast()
  const form = useForm({
    resolver: zodResolver(faqSetSchema),
    defaultValues: { approverName: '', items: data.live?.items ?? [] },
  })
  const items = useFieldArray({ control: form.control, name: 'items' })
  const { errors, isSubmitting } = form.formState

  const submit = form.handleSubmit(async (v) => {
    try {
      const set = await publish.mutateAsync(v)
      toast({ title: `FAQ version ${set.version} published`, variant: 'success' })
    } catch (err) {
      toast({ title: errorMessage(err, 'We could not publish the FAQs. Try again.'), variant: 'error' })
    }
  })

  return (
    <form noValidate onSubmit={submit} className="space-y-4 border-t border-line-1 pt-4">
      <div>
        <h3 className="font-medium text-text-strong">Approved FAQ answers</h3>
        <p className="text-sm text-text-2">
          {data.live
            ? `Version ${data.live.version}, approved by ${data.live.approverName} on ${formatDateTime(data.live.approvedAt)}. Publishing makes a new version; earlier versions are kept.`
            : 'No answers published yet.'}
        </p>
      </div>
      {items.fields.map((f, i) => (
        <fieldset key={f.id} className="space-y-3 rounded-card border border-line-2 p-3">
          <legend className="px-1 text-sm font-medium text-text">FAQ {i + 1}</legend>
          <Field id={`${businessId}-q-${i}`} label="Question" error={errors.items?.[i]?.question?.message} {...form.register(`items.${i}.question`)} />
          <Field id={`${businessId}-a-${i}`} as="textarea" label="Answer" error={errors.items?.[i]?.answer?.message} {...form.register(`items.${i}.answer`)} />
          <Button variant="secondary" onClick={() => items.remove(i)}>
            Remove FAQ {i + 1}
          </Button>
        </fieldset>
      ))}
      {errors.items?.message && <p className="text-sm text-danger">{errors.items.message}</p>}
      {items.fields.length < MAX_FAQS && (
        <Button variant="secondary" onClick={() => items.append({ question: '', answer: '' })}>
          Add FAQ
        </Button>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <Field id={`${businessId}-approver`} label="Approved by" className="min-w-56 flex-1" error={errors.approverName?.message} {...form.register('approverName')} />
        <Button type="submit" loading={isSubmitting}>
          Publish new version
        </Button>
      </div>
      {data.versions.length > 1 && (
        <details className="text-sm">
          <summary className="min-h-11 cursor-pointer py-2 font-medium text-blue-ink">Earlier versions</summary>
          <ul className="space-y-1 text-text-2">
            {data.versions.slice(1).map((v) => (
              <li key={v.version}>
                Version {v.version}, approved by {v.approverName} on {formatDateTime(v.approvedAt)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </form>
  )
}

export function ProfilePanel({ tenant }) {
  return (
    <div className="space-y-6">
      {tenant.businesses.map((b) => (
        <BusinessCard key={b.id} business={b}>
          <ProfileForm business={b} tenantId={tenant.id} />
          <FaqEditor businessId={b.id} />
        </BusinessCard>
      ))}
    </div>
  )
}

// ---------- Routing: callback inbox and fallback destination ----------

function RoutingForm({ business, tenantId }) {
  const update = useUpdateRouting(tenantId)
  const toast = useToast()
  const [pending, setPending] = useState(null)
  const form = useForm({
    resolver: zodResolver(routingSchema),
    defaultValues: { callbackInbox: business.callbackInbox ?? '', fallbackDestination: business.fallbackDestination ?? '' },
  })
  const { errors } = form.formState

  const confirm = async () => {
    try {
      await update.mutateAsync({ id: business.id, ...pending })
      toast({ title: 'Routing saved', variant: 'success' })
    } catch (err) {
      toast({ title: errorMessage(err, 'We could not save the routing. Try again.'), variant: 'error' })
      throw err
    }
  }

  return (
    <>
      <form noValidate onSubmit={form.handleSubmit(setPending)} className="space-y-4">
        <Field id={`inbox-${business.id}`} label="Callback inbox" type="email" help="Where new-lead alerts and callback requests are sent." error={errors.callbackInbox?.message} {...form.register('callbackInbox')} />
        <Field id={`fallback-${business.id}`} label="Fallback destination" help="Phone number or inbox used when AI is off or the channel is in fallback." error={errors.fallbackDestination?.message} {...form.register('fallbackDestination')} />
        <Button type="submit">Save routing</Button>
      </form>
      <ConfirmDialog
        open={pending != null}
        onOpenChange={(open) => !open && setPending(null)}
        title={`Change routing for ${business.name}?`}
        description="New alerts, callbacks and fallback calls and chats will go to the new destinations straight away."
        confirmLabel="Change routing"
        variant="primary"
        onConfirm={confirm}
      />
    </>
  )
}

export function RoutingPanel({ tenant }) {
  return (
    <div className="space-y-6">
      {tenant.businesses.map((b) => (
        <BusinessCard key={b.id} business={b}>
          <RoutingForm business={b} tenantId={tenant.id} />
        </BusinessCard>
      ))}
    </div>
  )
}

// ---------- Channels: each switched on its own ----------

/** Plan Section 12, step 8: a business's WhatsApp number. Linking it by QR comes after. */
function AddWhatsApp({ business, tenantId }) {
  const add = useAddWhatsApp(tenantId)
  const toast = useToast()
  return (
    <FormDialog
      trigger={
        <>
          Add WhatsApp number <span className="sr-only">for {business.name}</span>
        </>
      }
      title={`Add a WhatsApp number for ${business.name}`}
      description="The assistant answers customers who message this number. It starts working once the number is linked."
      submitLabel="Add number"
      onSubmit={async (form) => {
        const limit = String(form.get('monthlyLimit') ?? '').trim()
        await add.mutateAsync({ businessId: business.id, phoneNumber: form.get('phoneNumber'), monthlyLimit: limit === '' ? null : Number(limit) })
        toast({ title: `WhatsApp number added for ${business.name}`, variant: 'success' })
      }}
    >
      {(errors) => (
        <>
          <Field id={`wa-number-${business.id}`} name="phoneNumber" label="WhatsApp number" help="With the country code, like +1 902 555 0100." inputMode="tel" autoComplete="off" error={errors.phoneNumber} />
          <Field
            id={`wa-limit-${business.id}`}
            name="monthlyLimit"
            type="number"
            min="0"
            label="Conversations a month"
            help="One conversation is one customer in 24 hours. Leave empty for no cap."
            defaultValue="300"
            error={errors.monthlyLimit}
          />
        </>
      )}
    </FormDialog>
  )
}

function ChannelRow({ channel, business, tenantId, onAsk }) {
  const label = CHANNEL_KIND_LABELS[channel.kind]
  return (
    <li className="flex flex-col gap-3 border-t border-line-1 pt-4 first:border-t-0 first:pt-0 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="font-medium text-text-strong">
          {label}
          {channel.kind === 'whatsapp' && channel.phoneNumber && <span className="ml-2 font-mono text-sm font-normal text-text-2">+{channel.phoneNumber}</span>}
        </p>
        <p className="text-sm text-text-2">
          Now:{' '}
          <span className={cx('rounded-pill px-2 py-0.5 text-xs font-medium', STATE_CLASSES[channel.state])}>{CHANNEL_STATE_LABELS[channel.state]}</span>
          {channel.kind === 'whatsapp' && (
            <>
              {' '}
              <span className={cx('rounded-pill px-2 py-0.5 text-xs font-medium', LINK_STATUS_CLASSES[channel.linkStatus] ?? 'bg-soft-2 text-text-2')}>
                {LINK_STATUS_LABELS[channel.linkStatus] ?? 'Not linked yet'}
              </span>
            </>
          )}
        </p>
      </div>
      <div role="group" aria-label={`${label} for ${business.name}`} className="inline-flex overflow-hidden rounded-control border border-line-2">
        {CHANNEL_STATES.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={channel.state === s}
            onClick={() => channel.state !== s && onAsk({ channel, business, tenantId, to: s })}
            className={cx(
              'a-colors min-h-11 min-w-20 px-3 text-sm font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue',
              channel.state === s ? 'bg-dark-2 text-white' : 'bg-page text-text hover:bg-soft-2',
            )}
          >
            {CHANNEL_STATE_LABELS[s]}
          </button>
        ))}
      </div>
    </li>
  )
}

export function ChannelsPanel({ tenant }) {
  const update = useUpdateChannel(tenant.id)
  const toast = useToast()
  const [pending, setPending] = useState(null)

  const confirm = async () => {
    const { channel, to } = pending
    try {
      await update.mutateAsync({ id: channel.id, state: to })
      toast({ title: `${CHANNEL_KIND_LABELS[channel.kind]} is now ${CHANNEL_STATE_LABELS[to].toLowerCase()}`, variant: 'success' })
    } catch (err) {
      toast({ title: errorMessage(err, 'We could not change the channel. Try again.'), variant: 'error' })
      throw err
    }
  }

  return (
    <div className="space-y-6">
      {tenant.businesses.map((b) => (
        <BusinessCard key={b.id} business={b}>
          {b.channels.length ? (
            <ul className="space-y-4">
              {b.channels.map((c) => (
                <ChannelRow key={c.id} channel={c} business={b} tenantId={tenant.id} onAsk={setPending} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-text-2">No channels set up for this business.</p>
          )}
          {!b.channels.some((c) => c.kind === 'whatsapp') && (
            <div className="mt-4 border-t border-line-1 pt-4">
              <AddWhatsApp business={b} tenantId={tenant.id} />
            </div>
          )}
        </BusinessCard>
      ))}
      <ConfirmDialog
        open={pending != null}
        onOpenChange={(open) => !open && setPending(null)}
        title={pending ? `Turn ${CHANNEL_KIND_LABELS[pending.channel.kind].toLowerCase()} ${CHANNEL_STATE_LABELS[pending.to].toLowerCase()} for ${pending.business.name}?` : ''}
        description={pending ? `${CHANNEL_STATE_HELP[pending.to]} Only this channel changes.` : ''}
        confirmLabel={pending ? `Turn ${CHANNEL_STATE_LABELS[pending.to].toLowerCase()}` : 'Confirm'}
        variant={pending?.to === 'off' ? 'danger' : 'primary'}
        onConfirm={confirm}
      />
    </div>
  )
}

// ---------- Usage ----------

export function UsagePanel({ tenant }) {
  const [cycle, setCycle] = useState('current')
  const usage = useUsage({ cycle })
  const ids = new Set(tenant.businesses.map((b) => b.id))
  const rows = usage.data?.rows.filter((r) => ids.has(r.businessId)) ?? []
  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="tenant-usage-cycle" className="sr-only">
          Billing cycle
        </label>
        <select
          id="tenant-usage-cycle"
          value={cycle}
          onChange={(e) => setCycle(e.target.value)}
          className="h-10 rounded-pill border border-line-2 bg-page px-3 text-sm focus-visible:outline-2 focus-visible:outline-blue"
        >
          <option value="current">Current cycle</option>
          <option value="previous">Previous cycle</option>
        </select>
      </div>
      {usage.isPending ? (
        <Skeleton className="h-48" />
      ) : usage.isError ? (
        <ErrorState title="We could not load usage" action={{ label: 'Try again', onClick: () => usage.refetch() }} />
      ) : rows.length ? (
        <UsageCards rows={rows} />
      ) : (
        <EmptyState title="No usage to show" />
      )}
    </div>
  )
}

// ---------- Account: package, billing and status ----------

/** Billing status: setup fee received and the latest invoice. Kept by hand, or by Stripe for an account that pays by card. */
function BillingStatus({ tenant }) {
  const save = useBillingStatus(tenant.id)
  const toast = useToast()
  const [fee, setFee] = useState(Boolean(tenant.setupFeeReceived))
  const [invoice, setInvoice] = useState(tenant.invoiceStatus ?? 'not_sent')
  const changed = fee !== Boolean(tenant.setupFeeReceived) || invoice !== tenant.invoiceStatus

  async function submit(e) {
    e.preventDefault()
    try {
      await save.mutateAsync({ setupFeeReceived: fee, invoiceStatus: invoice })
      toast({ title: 'Billing status saved', variant: 'success' })
    } catch (err) {
      toast({ title: errorMessage(err, 'We could not save the billing status. Try again.'), variant: 'error' })
    }
  }

  return (
    <form onSubmit={submit} aria-labelledby="billing-status-title" className="space-y-4 rounded-card border border-line-1 bg-page p-4 sm:p-5">
      <h2 id="billing-status-title" className="font-display text-lg font-semibold text-text-strong">
        Billing status
      </h2>
      {tenant.paysByCard && (
        <p className="text-sm text-text-2">
          Pays by card. Stripe keeps this up to date. After a plan change or an added business, change the monthly amount in Stripe too. Cancelling the account stops the card payments.
        </p>
      )}
      <label className="flex min-h-11 items-center gap-2 text-sm text-text">
        <input type="checkbox" checked={fee} onChange={(e) => setFee(e.target.checked)} className="size-4" />
        Setup fee received
      </label>
      <Field id="invoice-status" label="Latest invoice" as="select" value={invoice} onChange={(e) => setInvoice(e.target.value)}>
        {INVOICE_STATUSES.map((s) => (
          <option key={s} value={s}>
            {INVOICE_STATUS_LABELS[s]}
          </option>
        ))}
      </Field>
      <Button type="submit" variant="secondary" disabled={!changed} loading={save.isPending}>
        Save billing status
      </Button>
    </form>
  )
}

const ACTIONS = {
  active: ['suspend', 'cancel'],
  suspended: ['activate', 'cancel'],
  cancelled: ['activate'],
  // A new account goes live only through its activation request in Approvals.
  onboarding: ['cancel'],
}
const ACTION_COPY = {
  suspend: {
    label: 'Suspend account',
    title: 'Suspend this account?',
    description: 'Staff are signed out and cannot sign in. Channels that are on switch to fallback. Leads are kept.',
    variant: 'danger',
  },
  cancel: {
    label: 'Cancel account',
    title: 'Cancel this account?',
    description: 'Staff are signed out and every channel is turned off. Leads are kept.',
    variant: 'danger',
  },
  activate: {
    label: 'Activate account',
    title: 'Activate this account?',
    description: 'Staff can sign in again. Channels stay as they are; turn each one back on in the Channels tab.',
    variant: 'primary',
  },
}

export function AccountPanel({ tenant }) {
  const change = useTenantStatus(tenant.id)
  const toast = useToast()
  const [action, setAction] = useState(null)
  const [reason, setReason] = useState('')

  const confirm = async () => {
    try {
      const updated = await change.mutateAsync({ action, reason: reason.trim() || undefined })
      toast({ title: `Account is now ${TENANT_STATUS_LABELS[updated.status].toLowerCase()}`, variant: 'success' })
      setReason('')
    } catch (err) {
      toast({ title: errorMessage(err, 'We could not change the account. Try again.'), variant: 'error' })
      throw err
    }
  }

  const allowances = [
    tenant.allowances.voiceMinutes != null && `${tenant.allowances.voiceMinutes} voice minutes`,
    tenant.allowances.chatSessions != null && `${tenant.allowances.chatSessions} chat sessions`,
  ].filter(Boolean)
  const rows = [
    ['Status', TENANT_STATUS_LABELS[tenant.status]],
    ['Package', `${planName(tenant.planCode)} (${tenant.planVersion})`],
    ['Monthly rate', formatCad(tenant.monthlyRateCents)],
    ['Setup fee', formatCad(tenant.setupFeeCents)],
    ['Allowance per business per cycle', allowances.join(', ') || 'None metered'],
    ['Private pricing agreement', tenant.privateException ? 'Yes' : 'No'],
    ['Activation date', formatDate(tenant.activationDate)],
    ['Billing day', `Day ${tenant.billingDay} of each month`],
  ]
  const copy = action ? ACTION_COPY[action] : null

  return (
    <div className="space-y-6">
      <dl className="grid gap-x-6 gap-y-3 rounded-card border border-line-1 bg-page p-4 sm:grid-cols-2 sm:p-5">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt className="text-sm text-text-2">{k}</dt>
            <dd className="font-medium text-text-strong">{v}</dd>
          </div>
        ))}
      </dl>
      {!tenant.internal && tenant.invoiceStatus && <BillingStatus key={`${tenant.setupFeeReceived}-${tenant.invoiceStatus}`} tenant={tenant} />}
      {tenant.status === 'onboarding' && (
        <p className="text-sm text-text-2">This account is still setting up. It goes live when you approve its activation request in Approvals.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {ACTIONS[tenant.status].map((a) => (
          <Button key={a} variant={ACTION_COPY[a].variant === 'danger' ? 'secondary' : 'primary'} onClick={() => setAction(a)}>
            {ACTION_COPY[a].label}
          </Button>
        ))}
      </div>
      <ConfirmDialog
        open={action != null}
        onOpenChange={(open) => !open && setAction(null)}
        title={copy?.title ?? ''}
        description={copy?.description ?? ''}
        confirmLabel={copy?.label ?? 'Confirm'}
        variant={copy?.variant ?? 'primary'}
        onConfirm={confirm}
      >
        <Field id="status-reason" as="textarea" label="Reason (optional, kept in the activity log)" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
      </ConfirmDialog>
    </div>
  )
}
