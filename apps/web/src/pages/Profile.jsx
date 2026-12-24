import { useState } from 'react'
import { Link } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Avatar, Button, Field, Segmented, useToast } from '../components/ui/index.js'
import { buttonClasses } from '../components/ui/buttonStyles.js'
import { describeAdminActivity } from '../features/admin/labels.js'
import { errorMessage, fieldErrorsOf } from '../features/app/errors.js'
import { Card, QueryState } from '../features/app/parts.jsx'
import { describeActivity, formatDateTime } from '../features/leads/labels.js'
import { PageHeader } from '../layouts/PageHeader.jsx'
import { api } from '../lib/apiClient.js'
import { ME_KEY, useAuth } from '../lib/auth.jsx'
import { FIRST_PAGES, setDashPrefs, useDashPrefs } from '../lib/dashPrefs.js'
import { APP_SCREEN_PATHS } from '../lib/screens.js'
import { useTitle } from '../lib/useTitle.js'

// /profile, for everyone who can sign in: their name, how they sign in, how they like the dashboard
// and what they did last. Email and role are changed by an admin.

const ROLE_LABELS = { admin: 'Admin', lead_staff: 'Lead staff', owner: 'Owner', business_staff: 'Business staff' }
const KEY = ['profile']
const formatDay = (iso) => new Date(iso).toLocaleDateString('en-CA', { day: 'numeric', month: 'short', year: 'numeric' })

function useUpdateProfile() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body) => api('/profile', { method: 'PATCH', body }),
    onSuccess: (profile) => {
      queryClient.setQueryData(KEY, profile)
      queryClient.setQueryData(ME_KEY, (me) => me && { ...me, user: { ...me.user, name: profile.name } })
      queryClient.invalidateQueries({ queryKey: ['members'] })
      queryClient.invalidateQueries({ queryKey: ['app', 'settings'] })
    },
  })
}

function Row({ title, note, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-2 py-3 last:border-0 last:pb-0">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-text-strong">{title}</p>
        <p className="text-[13px] text-text-2">{note}</p>
      </div>
      {children}
    </div>
  )
}

function Summary({ profile }) {
  const facts = [
    ['Leads owned', profile.leads.owned],
    ['Booked', profile.leads.booked],
    ['Last sign-in', profile.lastSignInAt ? formatDateTime(profile.lastSignInAt) : 'Not yet'],
    ['Member since', formatDay(profile.createdAt)],
  ]
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-4">
        <Avatar name={profile.name} className="size-[72px] font-display text-2xl" />
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2">
            <span className="font-display text-2xl font-bold text-text-strong">{profile.name}</span>
            <span className="rounded-pill bg-blue-tint px-2.5 py-1 text-xs font-medium text-blue-ink">{ROLE_LABELS[profile.role]}</span>
          </p>
          <p className="truncate text-sm text-text-2">{profile.email}</p>
        </div>
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-line-2 pt-4 md:grid-cols-4">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-[13px] text-text-2">{label}</dt>
            <dd className="font-semibold text-text-strong">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}

function Details({ profile }) {
  const [name, setName] = useState(profile.name)
  const [error, setError] = useState(null)
  const update = useUpdateProfile()
  const toast = useToast()

  async function save(e) {
    e.preventDefault()
    setError(null)
    try {
      const saved = await update.mutateAsync({ name })
      setName(saved.name)
      toast({ title: 'Name saved', variant: 'success' })
    } catch (err) {
      setError(fieldErrorsOf(err).name ?? errorMessage(err, 'We could not save that. Try again.'))
    }
  }

  return (
    <Card title="Personal details">
      <form noValidate onSubmit={save} className="space-y-4">
        <Field id="profile-name" label="Full name" autoComplete="name" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} error={error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="profile-email" label="Work email" type="email" value={profile.email} disabled />
          <Field id="profile-role" label="Role" value={ROLE_LABELS[profile.role]} disabled />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[13px] text-text-2">An admin changes your email or role.</p>
          <Button type="submit" loading={update.isPending} disabled={name.trim() === profile.name}>
            Save changes
          </Button>
        </div>
      </form>
    </Card>
  )
}

function Security({ profile }) {
  const { me } = useAuth()
  const toast = useToast()
  const [sending, setSending] = useState(false)

  async function sendLink() {
    setSending(true)
    try {
      await api('/auth/reset', { method: 'POST', body: { email: profile.email } })
      toast({ title: 'Check your email', description: 'The link to choose a new password can take a few minutes to arrive.', variant: 'success' })
    } catch (err) {
      toast({ title: errorMessage(err, 'We could not send the link. Try again.'), variant: 'error' })
    } finally {
      setSending(false)
    }
  }

  return (
    <Card title="Sign-in and security">
      <Row title="Password" note="We email you a link to choose a new one.">
        <Button variant="secondary" loading={sending} onClick={sendLink}>
          Change password
        </Button>
      </Row>
      <Row title="Two-step sign-in" note={profile.mfaEnabled ? 'On, with an authenticator app' : 'Off'}>
        {profile.mfaEnabled ? (
          <span className="rounded-pill bg-mint px-2.5 py-1 text-xs font-medium text-booked-ink">On</span>
        ) : (
          me?.screens?.includes('settings') && (
            <Link to={APP_SCREEN_PATHS.settings} className={buttonClasses({ variant: 'secondary' })}>
              Turn on in Settings
            </Link>
          )
        )}
      </Row>
    </Card>
  )
}

function Preferences({ profile }) {
  const { theme, menu, firstPage } = useDashPrefs()
  const update = useUpdateProfile()
  const toast = useToast()

  async function toggleEmail(e) {
    const notifyEmail = e.target.checked
    try {
      await update.mutateAsync({ notifyEmail })
      toast({ title: notifyEmail ? 'Lead emails turned on' : 'Lead emails turned off', variant: 'success' })
    } catch (err) {
      toast({ title: errorMessage(err, 'We could not save that. Try again.'), variant: 'error' })
    }
  }

  return (
    <Card title="Preferences">
      <Row title="Theme" note="On this browser only">
        <Segmented label="Theme" value={theme} onChange={(v) => setDashPrefs({ theme: v })} options={[['light', 'Light'], ['dark', 'Dark']]} />
      </Row>
      <Row title="Menu" note="Names, or icons only">
        <Segmented label="Menu" value={menu} onChange={(v) => setDashPrefs({ menu: v })} options={[['names', 'Names'], ['icons', 'Icons']]} />
      </Row>
      {profile.role === 'admin' ? (
        <Row title="First page" note="Opens after you sign in">
          <select
            aria-label="First page"
            value={firstPage}
            onChange={(e) => setDashPrefs({ firstPage: e.target.value })}
            className="a-colors h-10 rounded-[10px] border border-line-4 bg-page px-3 text-sm text-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue"
          >
            {FIRST_PAGES.map(([to, label]) => (
              <option key={to} value={to}>
                {label}
              </option>
            ))}
          </select>
        </Row>
      ) : (
        // Admins get no lead emails (apps/api/src/notifications.js), so they have no switch.
        <Row title="Lead emails" note="When a lead is assigned to you or a new one comes in">
          <input type="checkbox" role="switch" aria-label="Lead emails" className="switch" checked={profile.notifyEmail} disabled={update.isPending} onChange={toggleEmail} />
        </Row>
      )}
    </Card>
  )
}

function RecentActivity({ items }) {
  return (
    <Card title="Your recent activity">
      {items.length ? (
        <ol className="space-y-4">
          {items.map((a) => (
            <li key={a.id} className="flex gap-3">
              <span aria-hidden="true" className="mt-1.5 size-2.5 shrink-0 rounded-pill bg-blue" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-text-strong">{a.action.startsWith('lead.') ? describeActivity(a) : describeAdminActivity(a)}</p>
                <p className="text-[13px] text-text-2">{formatDateTime(a.createdAt)}</p>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-text-2">Nothing yet.</p>
      )}
    </Card>
  )
}

export default function Profile() {
  useTitle('My profile')
  const profile = useQuery({ queryKey: KEY, queryFn: () => api('/profile') })
  return (
    <section aria-labelledby="profile-title" className="space-y-5">
      <PageHeader id="profile-title" title="My profile" description="Your details, sign-in and preferences" />
      <QueryState query={profile} label="your profile">
        {(data) => (
          <>
            <Summary profile={data} />
            <div className="grid items-start gap-4 lg:grid-cols-2">
              <div className="grid gap-4">
                <Details profile={data} />
                <Security profile={data} />
              </div>
              <div className="grid gap-4">
                <Preferences profile={data} />
                <RecentActivity items={data.activity} />
              </div>
            </div>
          </>
        )}
      </QueryState>
    </section>
  )
}
