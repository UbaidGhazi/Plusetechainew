import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import * as Dialog from '@radix-ui/react-dialog'
import { useForm, useFormState } from 'react-hook-form'
import { LEAD_STATUSES } from '@pulse/shared'
import { Button, Field, Skeleton, StatusBadge, useToast } from '../components/ui/index.js'
import { buttonClasses } from '../components/ui/buttonStyles.js'
import { ApiError } from '../lib/apiClient.js'
import { useAuth } from '../lib/auth.jsx'
import { cx } from '../lib/cx.js'
import { useAddNote, useHistory, useLead, useMembers, useNotes, usePatchLead } from '../features/leads/api.js'
import { LEAD_CHANNEL_LABELS, LEAD_STATUS_LABELS, describeActivity, formatDateTime } from '../features/leads/labels.js'

// /app/leads/:id, /leads/:id and /admin/leads/:id (spec 8, 11): a drawer over the list on desktop, a full page on phones.
// System fields are read-only; owner, status, next action, due date, contact and request can
// be edited. A stale edit gets a conflict message instead of overwriting someone else's change.

const EDITABLE = ['ownerId', 'status', 'nextAction', 'dueDate', 'name', 'email', 'phone', 'request']
const FIELD_NAMES = { ownerId: 'owner', status: 'status', nextAction: 'next action', dueDate: 'due date', name: 'contact name', email: 'email', phone: 'phone', request: 'request' }

const formValues = (lead) => ({
  ownerId: lead.ownerId ?? '',
  status: lead.status,
  nextAction: lead.nextAction ?? '',
  dueDate: lead.dueDate ?? '',
  name: lead.contact.name,
  email: lead.contact.email ?? '',
  phone: lead.contact.phone ?? '',
  request: lead.request,
})

/** Only the fields that differ from the version the user started from. */
function buildPatch(values, base) {
  const from = formValues(base)
  const patch = { version: base.version }
  const changed = EDITABLE.filter((k) => (values[k] ?? '') !== from[k])
  for (const k of changed) {
    const v = values[k] === '' ? null : values[k]
    if (['name', 'email', 'phone'].includes(k)) patch.contact = { ...patch.contact, [k]: k === 'name' ? values[k] : v }
    else patch[k] = k === 'request' ? values[k] : v
  }
  return { patch, changed }
}

export default function LeadDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { search } = useLocation()
  const lead = useLead(id)
  // Back to the list this lead opened from (/app/leads, /leads or /admin/leads).
  const close = () => navigate({ pathname: '..', search })

  return (
    <Dialog.Root open onOpenChange={(open) => !open && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="a-fade fixed inset-0 z-40 hidden bg-dark-1/30 md:block" />
        <Dialog.Content
          aria-describedby={undefined}
          className="a-drawer fixed inset-0 z-50 flex flex-col overflow-y-auto bg-page shadow-xl md:inset-y-0 md:right-0 md:left-auto md:w-[36rem] md:border-l md:border-line-1"
        >
          <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line-1 bg-page px-4 py-3 md:px-6">
            <Dialog.Title className="font-display text-xl font-semibold text-text-strong">
              {lead.data ? (
                <>
                  Lead <span className="font-mono">{lead.data.ref}</span>
                </>
              ) : (
                'Lead'
              )}
            </Dialog.Title>
            <Dialog.Close className={buttonClasses({ variant: 'secondary', size: 'icon' })}>
              <span className="sr-only">Close lead</span>
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </Dialog.Close>
          </div>
          <div className="flex-1 space-y-8 px-4 py-5 md:px-6">
            {lead.isPending && (
              <div aria-busy="true" className="space-y-3">
                <span className="sr-only">Loading lead</span>
                <Skeleton className="h-6 w-1/2" />
                <Skeleton />
                <Skeleton className="h-32 w-full" />
              </div>
            )}
            {lead.isError && lead.error?.status === 404 && (
              <div className="a-fade rounded-card border border-line-2 bg-soft px-4 py-10 text-center">
                <p className="font-display text-lg font-semibold text-text-strong">Lead not found</p>
                <p className="mt-1 text-sm text-text-2">This lead does not exist, or it is not one you can see.</p>
                <Button variant="secondary" className="mt-4" onClick={close}>
                  Back to leads
                </Button>
              </div>
            )}
            {lead.isError && lead.error?.status !== 404 && (
              <div role="alert" className="a-fade rounded-card border border-danger/30 bg-danger-bg px-4 py-8 text-center">
                <p className="font-semibold text-danger">We could not load this lead</p>
                <Button variant="secondary" className="mt-4" onClick={() => lead.refetch()}>
                  Try again
                </Button>
              </div>
            )}
            {lead.data && (
              <>
                <SystemFields lead={lead.data} />
                <LeadEditor key={lead.data.id} initial={lead.data} />
                <Notes leadId={lead.data.id} />
                <History leadId={lead.data.id} />
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function SystemFields({ lead }) {
  const rows = [
    ['Lead ID', <span className="font-mono">{lead.ref}</span>],
    ['Business', lead.businessName],
    ['Channel', LEAD_CHANNEL_LABELS[lead.channel]],
    ['Created', formatDateTime(lead.createdAt)],
  ]
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-1">
        {lead.overdue && <StatusBadge status="Overdue" />}
        <StatusBadge status={LEAD_STATUS_LABELS[lead.status]} />
      </div>
      {/* How far along the lead is; the status itself is changed below. */}
      <div aria-hidden="true" className="mb-5 grid grid-cols-6 gap-1.5">
        {LEAD_STATUSES.map((s, i) => (
          <span key={s} className={cx('h-1.5 rounded-pill transition-colors duration-300', i <= LEAD_STATUSES.indexOf(lead.status) ? 'bg-blue' : 'bg-line-2')} />
        ))}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-text-2">{label}</dt>
            <dd className="text-text">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function LeadEditor({ initial }) {
  const [base, setBase] = useState(initial) // the version the user is editing from
  const [conflict, setConflict] = useState(null) // the newer version someone else saved
  const save = usePatchLead(initial.id)
  const members = useMembers()
  const toast = useToast()
  const { user } = useAuth()
  const form = useForm({ defaultValues: formValues(initial) })
  const { errors, isSubmitting, isDirty } = useFormState({ control: form.control })
  const owners = (members.data ?? []).filter((m) => m.businessIds.includes(initial.businessId))

  const submit = form.handleSubmit(async (values) => {
    const { patch, changed } = buildPatch(values, base)
    if (!changed.length) return
    try {
      const updated = await save.mutateAsync(patch)
      setBase(updated)
      setConflict(null)
      form.reset(formValues(updated))
      // The API queues an email alert (simulated) when someone else becomes the owner.
      const alerted = changed.includes('ownerId') && updated.ownerId && updated.ownerId !== user?.id
      toast({ title: 'Lead saved', description: alerted ? `${updated.ownerName} gets an email alert.` : undefined, variant: 'success' })
    } catch (err) {
      if (!(err instanceof ApiError)) return form.setError('root', { message: 'We could not save. Check your connection and try again.' })
      if (err.status === 409) return setConflict(err.body.error.current)
      const fields = err.body?.error?.fieldErrors
      if (err.status === 422 && fields) {
        for (const [name, messages] of Object.entries(fields)) {
          form.setError(name.replace(/^contact\./, ''), { message: messages[0] }, { shouldFocus: true })
        }
        return
      }
      form.setError('root', { message: err.message })
    }
  })

  const theirChanges = conflict
    ? EDITABLE.filter((k) => formValues(conflict)[k] !== formValues(base)[k]).map((k) => FIELD_NAMES[k])
    : []

  return (
    <form noValidate onSubmit={submit} aria-labelledby="edit-title" className="space-y-4">
      <h2 id="edit-title" className="font-display text-lg font-semibold text-text-strong">
        Follow-up
      </h2>
      {conflict && (
        <div role="alert" className="a-fade space-y-3 rounded-card border border-due-ink/30 bg-due-bg p-4 text-sm text-text">
          <p className="font-semibold">Someone else changed this lead while you were editing.</p>
          <p>
            {conflict.ownerName ? `${conflict.ownerName} is the owner now. ` : ''}
            They changed: {theirChanges.length ? theirChanges.join(', ') : 'details you are not editing'}. Your changes are not saved yet.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                setBase(conflict)
                form.reset(formValues(conflict))
                setConflict(null)
              }}
            >
              Use their version
            </Button>
            <Button
              onClick={() => {
                // Keep what the user typed, now on top of the latest version; they review and save again.
                setBase(conflict)
                setConflict(null)
              }}
            >
              Keep my changes
            </Button>
          </div>
        </div>
      )}
      {errors.root && (
        <p role="alert" className="rounded-control bg-danger-bg px-3 py-2 text-sm text-danger">
          {errors.root.message}
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="lead-owner" as="select" label="Owner" error={errors.ownerId?.message} {...form.register('ownerId')}>
          <option value="">Unassigned</option>
          {owners.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </Field>
        <Field id="lead-status" as="select" label="Status" error={errors.status?.message} {...form.register('status')}>
          {LEAD_STATUSES.map((s) => (
            <option key={s} value={s}>
              {LEAD_STATUS_LABELS[s]}
            </option>
          ))}
        </Field>
        <Field id="lead-next" label="Next action" maxLength={200} error={errors.nextAction?.message} {...form.register('nextAction')} />
        <Field
          id="lead-due"
          label="Due date"
          type="date"
          help="Required unless Booked or Closed."
          error={errors.dueDate?.message}
          {...form.register('dueDate')}
        />
      </div>
      <fieldset className="space-y-4">
        <legend className="mb-2 text-sm font-semibold text-text-strong">Contact and request</legend>
        <Field id="lead-name" label="Contact name" error={errors.name?.message} {...form.register('name')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="lead-email" label="Email" type="email" error={errors.email?.message} {...form.register('email')} />
          <Field id="lead-phone" label="Phone" type="tel" error={errors.phone?.message} {...form.register('phone')} />
        </div>
        <Field id="lead-request" as="textarea" label="Request" error={errors.request?.message} {...form.register('request')} />
        <p className="text-xs text-text-2">Corrections to contact details and the request are recorded in the history.</p>
      </fieldset>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" disabled={!isDirty || isSubmitting} onClick={() => form.reset(formValues(base))}>
          Undo changes
        </Button>
        <Button type="submit" loading={isSubmitting} disabled={!isDirty && !conflict}>
          {isSubmitting ? 'Saving…' : 'Save changes'}
        </Button>
      </div>
    </form>
  )
}

function Notes({ leadId }) {
  const notes = useNotes(leadId)
  const add = useAddNote(leadId)
  const form = useForm({ defaultValues: { body: '' } })
  const { errors, isSubmitting, submitCount } = form.formState

  const submit = form.handleSubmit(async ({ body }) => {
    if (!body.trim()) return form.setError('body', { message: 'Write a note first.' })
    try {
      await add.mutateAsync(body.trim())
      form.reset()
    } catch (err) {
      form.setError('body', { message: err instanceof ApiError && err.status < 500 ? err.message : 'We could not add the note. Try again.' })
    }
  })

  return (
    <section aria-labelledby="notes-title" className="space-y-3">
      <h2 id="notes-title" className="font-display text-lg font-semibold text-text-strong">
        Notes
      </h2>
      {notes.isPending ? (
        <Skeleton className="h-12 w-full" />
      ) : notes.data?.length ? (
        <ol className="space-y-3 border-l-2 border-line-2 pl-4">
          {notes.data.map((n) => (
            <li key={n.id} className="a-fade">
              <p className="whitespace-pre-wrap text-sm text-text">{n.body}</p>
              <p className="mt-1 text-xs text-text-2">
                {n.author?.name ?? 'System'} · {formatDateTime(n.createdAt)}
              </p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-text-2">No notes yet.</p>
      )}
      <form noValidate onSubmit={submit} className="space-y-2">
        <Field id="note-body" as="textarea" label="Add a note" maxLength={2000} error={errors.body?.message} shakeKey={submitCount} {...form.register('body')} />
        <div className="flex justify-end">
          <Button type="submit" variant="secondary" loading={isSubmitting}>
            {isSubmitting ? 'Adding…' : 'Add note'}
          </Button>
        </div>
      </form>
    </section>
  )
}

function History({ leadId }) {
  const history = useHistory(leadId)
  return (
    <section aria-labelledby="history-title" className="space-y-3 pb-6">
      <h2 id="history-title" className="font-display text-lg font-semibold text-text-strong">
        History
      </h2>
      {history.isPending ? (
        <Skeleton className="h-12 w-full" />
      ) : (
        <ol className="space-y-3 border-l-2 border-line-2 pl-4">
          {(history.data ?? []).map((h) => (
            <li key={h.id} className="a-fade text-sm">
              <p className="text-text">{describeActivity(h)}</p>
              <p className="mt-0.5 text-xs text-text-2">
                {h.actor?.name ?? 'System'} · {formatDateTime(h.createdAt)}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

