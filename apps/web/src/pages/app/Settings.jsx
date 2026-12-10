import { useToast } from '../../components/ui/index.js'
import { buttonClasses } from '../../components/ui/buttonStyles.js'
import { useSettings, useUpdateSettings } from '../../features/app/api.js'
import { Card, QueryState } from '../../features/app/parts.jsx'
import { errorMessage } from '../../features/app/errors.js'
import { TwoStepCard } from '../../features/mfa/TwoStepCard.jsx'
import { PageHeader } from '../../layouts/PageHeader.jsx'
import { useAuth } from '../../lib/auth.jsx'
import { useTitle } from '../../lib/useTitle.js'

// /app/settings: lead email alerts for the signed-in person, two-step sign-in, data export and the
// support contact.

const SUPPORT_EMAIL = import.meta.env.VITE_SUPPORT_EMAIL

export default function Settings() {
  useTitle('Settings')
  const { me } = useAuth()
  const settings = useSettings()
  const update = useUpdateSettings()
  const toast = useToast()

  async function toggle(e) {
    const notifyEmail = e.target.checked
    try {
      await update.mutateAsync({ notifyEmail })
      toast({ title: notifyEmail ? 'Lead emails turned on' : 'Lead emails turned off', variant: 'success' })
    } catch (err) {
      toast({ title: errorMessage(err, 'We could not save that. Try again.'), variant: 'error' })
    }
  }

  return (
    <section aria-labelledby="settings-title" className="space-y-6">
      <PageHeader id="settings-title" title="Settings" eyebrow="Dashboard" tint="price-peach" />
      <QueryState query={settings} label="your settings">
        {(data) => (
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Notification emails">
              <label className="flex min-h-11 items-center gap-3 text-sm text-text">
                <input type="checkbox" checked={data.notifyEmail} disabled={update.isPending} onChange={toggle} className="size-4" />
                Email me when a lead is assigned to me or a new lead comes in
              </label>
              <p className="mt-1 text-xs text-text-2">Sent to {data.email}.</p>
            </Card>
            <TwoStepCard enabled={data.mfaEnabled} />
            <Card title="Your data">
              <p className="text-sm text-text-2">Download your leads and usage as CSV files at any time.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {me?.screens?.includes('leads') && (
                  <a href="/api/leads/export" download className={buttonClasses({ variant: 'secondary' })}>
                    Export leads
                  </a>
                )}
                {me?.screens?.includes('usage') && (
                  <a href="/api/usage?format=csv" download className={buttonClasses({ variant: 'secondary' })}>
                    Export usage
                  </a>
                )}
              </div>
            </Card>
            <Card title="Support">
              {SUPPORT_EMAIL ? (
                <p className="text-sm text-text-2">
                  Email{' '}
                  <a href={`mailto:${SUPPORT_EMAIL}`} className="font-medium text-blue-ink underline-offset-4 hover:underline">
                    {SUPPORT_EMAIL}
                  </a>
                  . We reply within one business day.
                </p>
              ) : (
                <p className="text-sm text-text-2">Contact your Deskavo account manager.</p>
              )}
            </Card>
          </div>
        )}
      </QueryState>
    </section>
  )
}
