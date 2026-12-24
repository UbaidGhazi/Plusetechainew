import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import { api } from '../../lib/apiClient.js'
import { ADMIN_CREATABLE_ROLES, ROLE_LABELS, USER_ROLES } from '@pulse/shared'
import { Avatar, Button, ConfirmDialog, DataTable, Field, useToast } from '../../components/ui/index.js'
import { AgentStat } from '../../features/admin/AgentStat.jsx'
import { useCreateUser, useResetMfa, useTenants, useUpdateUser, useUsers } from '../../features/admin/api.js'
import { errorMessage } from '../../features/app/errors.js'
import { FormDialog, QueryState } from '../../features/app/parts.jsx'
import { formatDateTime } from '../../features/leads/labels.js'
import { PageHeader } from '../../layouts/PageHeader.jsx'
import { useAuth } from '../../lib/auth.jsx'
import { cx } from '../../lib/cx.js'
import { useTitle } from '../../lib/useTitle.js'

// /admin/users: admin, lead staff and owner accounts are created here (business staff are invited
// by their owner). Roles change within Pulse's team or within one account. Reset two-step sign-in
// signs the person out; they set it up again at the next sign-in.

const ROLE_GROUP = { admin: ['admin', 'lead_staff'], lead_staff: ['admin', 'lead_staff'], owner: ['owner', 'business_staff'], business_staff: ['owner', 'business_staff'] }
const ROLE_CLASSES = { admin: 'bg-blue-tint text-blue-ink', lead_staff: 'bg-assigned-bg text-assigned-ink', owner: 'bg-due-bg text-due-ink', business_staff: 'bg-soft-2 text-text-2' }
const pill = 'inline-flex rounded-pill px-2.5 py-1 text-xs font-semibold whitespace-nowrap'
const STATUS_LABELS = { active: 'Active', suspended: 'Suspended' }
// Why an invitation did not reach the person's inbox.
const NOT_EMAILED = {
  preview: 'Email is not set up yet (SMTP_PASS is empty), so it was only saved in .data/mail-preview. Add SMTP_PASS to .env, restart the API, then use Send invite.',
  not_sent: 'Email is not set up. Use Send invite once it is.',
}

const selectClass =
  'a-colors h-11 rounded-pill border border-line-2 bg-page px-3 text-sm text-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue'

function CreateUser() {
  const create = useCreateUser()
  const tenants = useTenants()
  const toast = useToast()
  const [role, setRole] = useState('lead_staff')
  const accounts = (tenants.data ?? []).filter((t) => t.status !== 'cancelled')
  return (
    <FormDialog
      trigger="Create account"
      triggerVariant="primary"
      title="Create an account"
      description="They get an invitation email with a link to choose their password, then sign in with this email. Admins and lead staff also set up two-step sign-in the first time."
      submitLabel="Create account"
      onSubmit={async (form) => {
        const made = await create.mutateAsync({ name: form.get('name'), email: form.get('email'), role: form.get('role'), tenantId: form.get('tenantId') || undefined })
        toast(
          made.inviteSent
            ? { title: 'Account created', description: `Invitation sent to ${made.email}.`, variant: 'success' }
            : { title: 'Account created, invitation not emailed', description: NOT_EMAILED[made.invite] ?? NOT_EMAILED.not_sent, variant: 'error' },
        )
      }}
    >
      {(errors) => (
        <>
          <Field id="nu-name" name="name" label="Name" autoComplete="off" error={errors.name} />
          <Field id="nu-email" name="email" type="email" label="Work email" autoComplete="off" error={errors.email} />
          <Field id="nu-role" name="role" label="Role" as="select" value={role} onChange={(e) => setRole(e.target.value)} error={errors.role}>
            {ADMIN_CREATABLE_ROLES.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </Field>
          {role === 'owner' && (
            <Field id="nu-tenant" name="tenantId" label="Account they own" as="select" defaultValue="" error={errors.tenantId}>
              <option value="">Choose an account</option>
              {accounts.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Field>
          )}
        </>
      )}
    </FormDialog>
  )
}

function EditUser({ user }) {
  const update = useUpdateUser()
  const toast = useToast()
  return (
    <FormDialog
      trigger={
        <>
          Edit <span className="sr-only">{user.name}</span>
        </>
      }
      title={`Edit ${user.name}`}
      description="A change signs them out at once; the new role applies at their next sign-in."
      submitLabel="Save"
      onSubmit={async (form) => {
        const body = {}
        if (form.get('role') !== user.role) body.role = form.get('role')
        if (form.get('status') !== user.status) body.status = form.get('status')
        if (!Object.keys(body).length) return
        await update.mutateAsync({ id: user.id, ...body })
        toast({ title: `${user.name} updated`, variant: 'success' })
      }}
    >
      {(errors) => (
        <>
          <Field id={`eu-role-${user.id}`} name="role" label="Role" as="select" defaultValue={user.role} error={errors.role}>
            {ROLE_GROUP[user.role].map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </Field>
          <Field id={`eu-status-${user.id}`} name="status" label="Status" as="select" defaultValue={user.status} error={errors.status}>
            <option value="active">Active</option>
            <option value="suspended">Suspended (cannot sign in)</option>
          </Field>
        </>
      )}
    </FormDialog>
  )
}

export default function Users() {
  useTitle('Users')
  const { user: self } = useAuth()
  const [params, setParams] = useSearchParams()
  const filters = { q: params.get('q') ?? '', role: params.get('role') ?? '' }
  const users = useUsers(filters)
  const reset = useResetMfa()
  const invite = useMutation({ mutationFn: (id) => api(`/admin/users/${id}/invite`, { method: 'POST', body: {} }) })
  const toast = useToast()
  const [resetting, setResetting] = useState(null)
  const [search, setSearch] = useState(filters.q)

  const update = (key, value) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  const columns = [
    {
      key: 'name',
      header: 'Person',
      render: (u) => (
        <span className="flex min-w-0 items-center gap-3">
          <Avatar name={u.name} className="size-9" />
          <span className="min-w-0">
            <span className="block font-semibold text-text-strong">{u.name}</span>
            <span className="block text-[13px] break-all text-text-2 @min-[60rem]:min-w-40">{u.email}</span>
          </span>
        </span>
      ),
    },
    { key: 'role', header: 'Role', render: (u) => <span className={cx(pill, ROLE_CLASSES[u.role])}>{ROLE_LABELS[u.role]}</span> },
    { key: 'tenantName', header: 'Account', render: (u) => u.tenantName ?? 'Deskavo' },
    {
      key: 'mfaEnabled',
      header: 'Two-step',
      render: (u) => (
        <span className={cx(pill, u.mfaEnabled ? 'bg-mint text-booked-ink' : 'bg-soft-2 text-text-2')}>
          {u.mfaEnabled ? 'On' : 'Not set up'}
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (u) => <span className={cx(pill, u.status === 'active' ? 'bg-mint text-booked-ink' : 'bg-danger-bg text-danger')}>{STATUS_LABELS[u.status] ?? u.status}</span> },
    {
      key: 'lastSignInAt',
      header: 'Last sign-in',
      render: (u) =>
        u.lastSignInAt ? formatDateTime(u.lastSignInAt) : u.passwordSet ? 'Never' : <span className="text-text-2">Invited, no password yet</span>,
    },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      render: (u) =>
        u.id === self?.id ? (
          <span className="text-xs text-text-2">You</span>
        ) : (
          <div className="flex flex-wrap gap-2">
            <EditUser user={u} />
            {!u.passwordSet && u.status === 'active' && (
              <Button
                variant="secondary"
                aria-label={`Send invite to ${u.name} again`}
                disabled={invite.isPending}
                onClick={() =>
                  invite.mutate(u.id, {
                    onSuccess: (r) =>
                      toast(
                        r.inviteSent
                          ? { title: `Invitation sent to ${u.email}`, description: 'The link works once, for 72 hours.', variant: 'success' }
                          : { title: 'Invitation not emailed', description: NOT_EMAILED[r.invite] ?? NOT_EMAILED.not_sent, variant: 'error' },
                      ),
                    onError: (err) => toast({ title: 'Invitation not sent', description: err?.message ?? 'Try again.', variant: 'error' }),
                  })
                }
              >
                Send invite
              </Button>
            )}
            {u.mfaEnabled && (
              <Button variant="secondary" aria-label={`Reset two-step sign-in for ${u.name}`} onClick={() => setResetting(u)}>
                Reset two-step
              </Button>
            )}
          </div>
        ),
    },
  ]

  return (
    <section aria-labelledby="users-title" className="glass-stage space-y-6">
      <PageHeader id="users-title" title="Users" description="Everyone who can sign in, their role and their two-step sign-in." actions={<CreateUser />} />
      <div className="flex flex-wrap gap-2">
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault()
            update('q', search.trim())
          }}
          className="flex gap-2"
        >
          <label htmlFor="users-search" className="sr-only">
            Search users
          </label>
          <input id="users-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, email or account" className={cx(selectClass, 'w-56')} />
          <Button type="submit" variant="secondary">
            Search
          </Button>
        </form>
        <label htmlFor="users-role" className="sr-only">
          Role
        </label>
        <select id="users-role" value={filters.role} onChange={(e) => update('role', e.target.value)} className={selectClass}>
          <option value="">All roles</option>
          {USER_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
      </div>
      <QueryState query={users} label="users">
        {(data) => (
          <div className="space-y-6">
            <dl className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
              <AgentStat icon="users" tone="violet" label="People" value={data.items.length} />
              <AgentStat icon="agents" label="Deskavo team" value={data.items.filter((u) => ['admin', 'lead_staff'].includes(u.role)).length} />
              <AgentStat icon="businesses" tone="amber" label="Business people" value={data.items.filter((u) => ['owner', 'business_staff'].includes(u.role)).length} />
              <AgentStat icon="approvals" tone="green" label="Two-step on" value={data.items.filter((u) => u.mfaEnabled).length} />
            </dl>
            <DataTable caption="Users" columns={columns} rows={data.items} empty={{ title: 'No one matches', message: 'Try another search or role.' }} />
          </div>
        )}
      </QueryState>
      <ConfirmDialog
        open={Boolean(resetting)}
        onOpenChange={(open) => !open && setResetting(null)}
        title={`Reset two-step sign-in for ${resetting?.name ?? ''}?`}
        description="They are signed out now. Admins and lead staff set it up again at their next sign-in; others can turn it on again in Settings."
        confirmLabel="Reset"
        variant="danger"
        onConfirm={async () => {
          try {
            await reset.mutateAsync(resetting.id)
            toast({ title: `Two-step sign-in reset for ${resetting.name}`, variant: 'success' })
          } catch (err) {
            toast({ title: errorMessage(err, 'We could not reset it. Try again.'), variant: 'error' })
            throw err
          }
        }}
      />
    </section>
  )
}
