import { useState } from 'react'
import { ROLE_LABELS } from '@pulse/shared'
import { Avatar, Button, ConfirmDialog, DataTable, Field, useToast } from '../../components/ui/index.js'
import { useInvite, useRemoveMember, useTeam } from '../../features/app/api.js'
import { FormDialog, QueryState } from '../../features/app/parts.jsx'
import { errorMessage } from '../../features/app/errors.js'
import { PageHeader } from '../../layouts/PageHeader.jsx'
import { useAuth } from '../../lib/auth.jsx'
import { useTitle } from '../../lib/useTitle.js'

// /app/team (owners only): invite and remove business staff. Removing someone signs them out at
// once; the leads and notes they worked on are kept.

function Invite({ businesses }) {
  const invite = useInvite()
  const toast = useToast()
  return (
    <FormDialog
      trigger="Invite staff"
      triggerVariant="primary"
      title="Invite a staff member"
      description="They get an email to sign in, and see only the businesses you choose. Staff cannot change the plan, billing or team."
      submitLabel="Send invite"
      onSubmit={async (form) => {
        await invite.mutateAsync({ name: form.get('name'), email: form.get('email'), businessIds: form.getAll('businessIds') })
        toast({ title: 'Invite sent', variant: 'success' })
      }}
    >
      {(errors) => (
        <>
          <Field id="inv-name" name="name" label="Name" autoComplete="off" error={errors.name} />
          <Field id="inv-email" name="email" type="email" label="Work email" autoComplete="off" error={errors.email} />
          <fieldset>
            <legend className="text-sm font-medium text-text">Businesses</legend>
            {errors.businessIds && <p className="mt-1 text-sm text-danger">{errors.businessIds}</p>}
            <ul className="mt-2 space-y-1">
              {businesses.map((b) => (
                <li key={b.id}>
                  <label className="flex min-h-11 items-center gap-2 text-sm text-text">
                    <input type="checkbox" name="businessIds" value={b.id} defaultChecked={businesses.length === 1} className="size-4" />
                    {b.name}
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        </>
      )}
    </FormDialog>
  )
}

export default function Team() {
  useTitle('Team')
  const { me } = useAuth()
  const team = useTeam()
  const remove = useRemoveMember()
  const toast = useToast()
  const [removing, setRemoving] = useState(null)
  const businesses = me?.businesses ?? []
  const nameOf = (id) => businesses.find((b) => b.id === id)?.name

  const columns = [
    {
      key: 'name',
      header: 'Person',
      render: (m) => (
        <span className="flex min-w-0 items-center gap-3">
          <Avatar name={m.name} className="size-9" />
          <span className="min-w-0">
            <span className="block font-semibold text-text-strong">{m.name}</span>
            <span className="block text-[13px] break-all text-text-2">{m.email}</span>
          </span>
        </span>
      ),
    },
    { key: 'role', header: 'Role', render: (m) => ROLE_LABELS[m.role] },
    { key: 'businessIds', header: 'Businesses', render: (m) => (m.role === 'owner' ? 'All' : m.businessIds.map(nameOf).filter(Boolean).join(', ') || 'None') },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      render: (m) =>
        m.role === 'business_staff' ? (
          <Button variant="secondary" aria-label={`Remove ${m.name}`} onClick={() => setRemoving(m)}>
            Remove
          </Button>
        ) : null,
    },
  ]

  return (
    <section aria-labelledby="team-title" className="glass-stage space-y-6">
      <PageHeader id="team-title" title="Team" description="People who can sign in to your dashboard." actions={<Invite businesses={businesses} />} />
      <QueryState query={team} label="your team">
        {(data) => <DataTable caption="Team" columns={columns} rows={data.members} empty={{ title: 'No one here yet' }} />}
      </QueryState>
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Remove ${removing?.name ?? ''}?`}
        description="They are signed out at once and cannot sign in again. Leads and notes they worked on are kept."
        confirmLabel="Remove"
        onConfirm={async () => {
          try {
            await remove.mutateAsync(removing.id)
            toast({ title: `${removing.name} removed`, variant: 'success' })
          } catch (err) {
            toast({ title: errorMessage(err, 'We could not remove them. Try again.'), variant: 'error' })
            throw err
          }
        }}
      />
    </section>
  )
}
