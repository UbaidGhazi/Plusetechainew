import { useNavigate } from 'react-router'
import * as Dialog from '@radix-ui/react-dialog'
import { useFieldArray, useForm } from 'react-hook-form'
import { PLANS, PLANS_VERSION, fieldErrors, planByCode, tenantCreateSchema, todayIn } from '@pulse/shared'
import { Button, Field, useToast } from '../../components/ui/index.js'
import { ApiError } from '../../lib/apiClient.js'
import { useCreateTenant } from './api.js'
import { TIME_ZONES, zoneLabel } from './labels.js'

// Create tenant (spec 12). Prices are entered in dollars and sent in cents. Picking a package
// fills in its listed prices and allowances, which can then be changed for a private agreement.

const dollars = (cents) => (cents == null ? '' : String(cents / 100))
const toCents = (v) => (v === '' || v == null ? NaN : Math.round(Number(v) * 100))
const toCount = (v) => (v === '' || v == null ? undefined : Number(v))

// Form field names for the API's field paths.
const FIELD_FOR = {
  setupFeeCents: 'setupFee',
  monthlyRateCents: 'monthlyRate',
  'allowances.voiceMinutes': 'voiceMinutes',
  'allowances.chatSessions': 'chatSessions',
}

function planDefaults(code) {
  const plan = planByCode(code)
  return {
    setupFee: dollars(plan?.setupCents ?? 0),
    monthlyRate: dollars(plan?.monthlyCents ?? 0),
    voiceMinutes: plan?.allowances.voiceMinutes ?? '',
    chatSessions: plan?.allowances.chatSessions ?? '',
  }
}

export function CreateTenantDialog({ open, onOpenChange }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="a-fade fixed inset-0 z-40 bg-dark-1/40" />
        <Dialog.Content className="a-dialog fixed inset-x-4 top-[5vh] z-50 mx-auto max-h-[90vh] max-w-xl overflow-y-auto rounded-card bg-page p-6 shadow-xl">
          <Dialog.Title className="font-display text-xl font-semibold text-text-strong">Create tenant</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-text-2">
            A new customer account with its first businesses. Each business starts with the web form on.
          </Dialog.Description>
          {open && <CreateTenantForm onDone={() => onOpenChange(false)} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function CreateTenantForm({ onDone }) {
  const create = useCreateTenant()
  const toast = useToast()
  const navigate = useNavigate()
  const first = PLANS[0].code
  const form = useForm({
    defaultValues: {
      name: '',
      planCode: first,
      ...planDefaults(first),
      privateException: false,
      activationDate: todayIn('America/Toronto'),
      billingDay: 1,
      businesses: [{ name: '', timeZone: 'America/Toronto' }],
    },
  })
  const { errors, isSubmitting, submitCount } = form.formState
  const businesses = useFieldArray({ control: form.control, name: 'businesses' })

  const planField = form.register('planCode', {
    onChange: (e) => {
      for (const [k, v] of Object.entries(planDefaults(e.target.value))) form.setValue(k, v)
    },
  })

  const showErrors = (fields) => {
    let focused = false
    for (const [path, messages] of Object.entries(fields)) {
      const name = FIELD_FOR[path] ?? path
      const message = name === 'setupFee' || name === 'monthlyRate' ? 'Enter an amount in dollars, e.g. 79.' : messages[0]
      form.setError(name, { message }, { shouldFocus: !focused })
      focused = true
    }
  }

  const submit = form.handleSubmit(async (v) => {
    const body = {
      name: v.name,
      planCode: v.planCode,
      planVersion: PLANS_VERSION,
      setupFeeCents: toCents(v.setupFee),
      monthlyRateCents: toCents(v.monthlyRate),
      allowances: { voiceMinutes: toCount(v.voiceMinutes), chatSessions: toCount(v.chatSessions) },
      privateException: v.privateException,
      activationDate: v.activationDate,
      billingDay: Number(v.billingDay),
      businesses: v.businesses,
    }
    const parsed = tenantCreateSchema.safeParse(body)
    if (!parsed.success) return showErrors(fieldErrors(parsed.error))
    try {
      const tenant = await create.mutateAsync(parsed.data)
      toast({ title: `${tenant.name} created`, variant: 'success' })
      onDone()
      navigate(`/admin/tenants/${tenant.id}`)
    } catch (err) {
      const fields = err instanceof ApiError ? err.body?.error?.fieldErrors : null
      if (fields) showErrors(fields)
      else form.setError('root', { message: 'We could not create the tenant. Try again.' })
    }
  })

  return (
    <form noValidate onSubmit={submit} className="mt-5 space-y-4">
      {errors.root && (
        <p role="alert" className="rounded-control bg-danger-bg px-3 py-2 text-sm text-danger">
          {errors.root.message}
        </p>
      )}
      <Field id="tenant-name" label="Account name" required error={errors.name?.message} shakeKey={submitCount} {...form.register('name')} />
      <Field id="tenant-plan" as="select" label="Package" error={errors.planCode?.message} {...planField}>
        {PLANS.map((p) => (
          <option key={p.code} value={p.code}>
            {p.name}
          </option>
        ))}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="tenant-setup" label="Setup fee (C$)" type="number" min="0" step="0.01" error={errors.setupFee?.message} {...form.register('setupFee')} />
        <Field id="tenant-monthly" label="Monthly rate (C$)" type="number" min="0" step="0.01" error={errors.monthlyRate?.message} {...form.register('monthlyRate')} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="tenant-voice" label="Voice minutes per cycle" type="number" min="0" help="Leave blank if not included." error={errors.voiceMinutes?.message} {...form.register('voiceMinutes')} />
        <Field id="tenant-chats" label="Chat sessions per cycle" type="number" min="0" help="Leave blank if not included." error={errors.chatSessions?.message} {...form.register('chatSessions')} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="tenant-activation" label="Activation date" type="date" error={errors.activationDate?.message} {...form.register('activationDate')} />
        <Field id="tenant-billing" label="Billing day" type="number" min="1" max="28" help="Day of the month each cycle starts (1–28)." error={errors.billingDay?.message} {...form.register('billingDay')} />
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm text-text">
        <input type="checkbox" className="size-4 accent-blue" {...form.register('privateException')} />
        Private pricing agreement
      </label>

      <fieldset className="space-y-3">
        <legend className="text-sm font-medium text-text">Businesses</legend>
        {errors.businesses?.message && <p className="text-sm text-danger">{errors.businesses.message}</p>}
        {businesses.fields.map((f, i) => (
          <div key={f.id} className="grid gap-3 rounded-card border border-line-2 p-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <Field id={`business-${i}-name`} label={`Business ${i + 1} name`} error={errors.businesses?.[i]?.name?.message} {...form.register(`businesses.${i}.name`)} />
            <Field id={`business-${i}-tz`} as="select" label={`Business ${i + 1} time zone`} {...form.register(`businesses.${i}.timeZone`)}>
              {TIME_ZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {zoneLabel(tz)}
                </option>
              ))}
            </Field>
            {businesses.fields.length > 1 && (
              <Button variant="secondary" onClick={() => businesses.remove(i)}>
                Remove business {i + 1}
              </Button>
            )}
          </div>
        ))}
        {businesses.fields.length < 10 && (
          <Button variant="secondary" onClick={() => businesses.append({ name: '', timeZone: 'America/Toronto' })}>
            Add business
          </Button>
        )}
      </fieldset>

      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Dialog.Close asChild>
          <Button variant="secondary">Cancel</Button>
        </Dialog.Close>
        <Button type="submit" loading={isSubmitting}>
          {isSubmitting ? 'Creating…' : 'Create tenant'}
        </Button>
      </div>
    </form>
  )
}
