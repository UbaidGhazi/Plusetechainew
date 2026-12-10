import { useNavigate } from 'react-router'
import * as Dialog from '@radix-ui/react-dialog'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { LEAD_STATUSES, MANUAL_LEAD_SOURCES, manualLeadSchema, todayIn } from '@pulse/shared'
import { Button, Field, useToast } from '../../components/ui/index.js'
import { ApiError } from '../../lib/apiClient.js'
import { useAuth } from '../../lib/auth.jsx'
import { useCreateLead, useMembers } from './api.js'
import { LEAD_CHANNEL_LABELS, LEAD_STATUS_LABELS } from './labels.js'

// Manual lead (spec 11: channel "manual"), e.g. from a walk-in or a call to a personal phone, or a
// WhatsApp chat logged by hand (Section 10: channel "whatsapp").

export function NewLeadDialog({ open, onOpenChange }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="a-fade fixed inset-0 z-40 bg-dark-1/40" />
        <Dialog.Content className="a-dialog fixed inset-x-4 top-[5vh] z-50 mx-auto max-h-[90vh] max-w-lg overflow-y-auto rounded-card bg-page p-6 shadow-xl">
          <Dialog.Title className="font-display text-xl font-semibold text-text-strong">New lead</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-text-2">
            Add a lead that came in some other way, such as a walk-in or a WhatsApp chat.
          </Dialog.Description>
          {open && <NewLeadForm onDone={() => onOpenChange(false)} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function NewLeadForm({ onDone }) {
  const { me } = useAuth()
  const members = useMembers()
  const create = useCreateLead()
  const toast = useToast()
  const navigate = useNavigate()
  const businesses = me?.businesses ?? []
  const first = businesses[0]

  const form = useForm({
    resolver: zodResolver(manualLeadSchema),
    defaultValues: {
      businessId: first?.id ?? '',
      source: 'manual',
      name: '',
      email: '',
      phone: '',
      request: '',
      ownerId: '',
      status: 'new',
      nextAction: '',
      dueDate: first ? todayIn(first.timeZone) : '',
    },
  })
  const { errors, isSubmitting, submitCount } = form.formState
  const businessId = useWatch({ control: form.control, name: 'businessId' })
  const owners = (members.data ?? []).filter((m) => m.businessIds.includes(businessId))

  const submit = form.handleSubmit(async (values) => {
    try {
      const lead = await create.mutateAsync(values)
      toast({ title: `Lead ${lead.ref} added`, variant: 'success' })
      onDone()
      navigate(lead.id) // relative: opens under whichever lead list this dialog is on
    } catch (err) {
      const fields = err instanceof ApiError ? err.body?.error?.fieldErrors : null
      if (fields) {
        for (const [name, messages] of Object.entries(fields)) form.setError(name, { message: messages[0] }, { shouldFocus: true })
      } else {
        form.setError('root', { message: err instanceof ApiError && err.status < 500 ? err.message : 'We could not add the lead. Try again.' })
      }
    }
  })

  return (
    <form noValidate onSubmit={submit} className="mt-5 space-y-4">
      {errors.root && (
        <p role="alert" className="rounded-control bg-danger-bg px-3 py-2 text-sm text-danger">
          {errors.root.message}
        </p>
      )}
      {businesses.length > 1 && (
        <Field id="new-business" as="select" label="Business" error={errors.businessId?.message} {...form.register('businessId')}>
          {businesses.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Field>
      )}
      <Field id="new-source" as="select" label="Came in by" {...form.register('source')}>
        {MANUAL_LEAD_SOURCES.map((s) => (
          <option key={s} value={s}>
            {s === 'manual' ? 'Other (walk-in, personal phone…)' : LEAD_CHANNEL_LABELS[s]}
          </option>
        ))}
      </Field>
      <Field id="new-name" label="Contact name" required error={errors.name?.message} shakeKey={submitCount} {...form.register('name')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="new-email" label="Email" type="email" error={errors.email?.message} shakeKey={submitCount} {...form.register('email')} />
        <Field id="new-phone" label="Phone" type="tel" error={errors.phone?.message} {...form.register('phone')} />
      </div>
      <Field id="new-request" as="textarea" label="Request" required error={errors.request?.message} shakeKey={submitCount} {...form.register('request')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="new-owner" as="select" label="Owner" error={errors.ownerId?.message} {...form.register('ownerId', { setValueAs: (v) => v || null })}>
          <option value="">Unassigned</option>
          {owners.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </Field>
        <Field id="new-status" as="select" label="Status" {...form.register('status')}>
          {LEAD_STATUSES.map((s) => (
            <option key={s} value={s}>
              {LEAD_STATUS_LABELS[s]}
            </option>
          ))}
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="new-next" label="Next action" error={errors.nextAction?.message} {...form.register('nextAction')} />
        <Field id="new-due" label="Due date" type="date" error={errors.dueDate?.message} shakeKey={submitCount} {...form.register('dueDate')} />
      </div>
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Dialog.Close asChild>
          <Button variant="secondary">Cancel</Button>
        </Dialog.Close>
        <Button type="submit" loading={isSubmitting}>
          {isSubmitting ? 'Adding…' : 'Add lead'}
        </Button>
      </div>
    </form>
  )
}
