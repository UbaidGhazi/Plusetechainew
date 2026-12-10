import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button, Field, useToast } from '../../components/ui/index.js'
import { api } from '../../lib/apiClient.js'
import { Card } from '../app/parts.jsx'
import { errorMessage, fieldErrorsOf } from '../app/errors.js'
import { MfaSecret } from './MfaSecret.jsx'

// Settings: two-step sign-in is offered to owners and business staff (required for Pulse's team).
// Turning it off is not offered here: a Deskavo admin resets it, e.g. after a lost phone.

export function TwoStepCard({ enabled }) {
  const queryClient = useQueryClient()
  const toast = useToast()
  const [setup, setSetup] = useState(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  async function start() {
    setBusy(true)
    try {
      setSetup(await api('/auth/mfa/enroll', { method: 'POST' }))
      setError(null)
    } catch (err) {
      toast({ title: errorMessage(err, 'We could not start the setup. Try again.'), variant: 'error' })
    } finally {
      setBusy(false)
    }
  }

  async function confirm(e) {
    e.preventDefault()
    if (!/^\d{6}$/.test(code.trim())) return setError('Enter the 6-digit code.')
    setBusy(true)
    try {
      await api('/auth/mfa/enroll/confirm', { method: 'POST', body: { code: code.trim() } })
      setSetup(null)
      setCode('')
      await queryClient.invalidateQueries({ queryKey: ['app', 'settings'] })
      toast({ title: 'Two-step sign-in is on', variant: 'success' })
    } catch (err) {
      const fe = fieldErrorsOf(err).code
      if (fe) setError(fe)
      else {
        setSetup(null)
        toast({ title: errorMessage(err, 'The setup timed out. Start again.'), variant: 'error' })
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card title="Two-step sign-in">
      {enabled ? (
        <p className="text-sm text-text-2">On. Each sign-in asks for a code from your authenticator app. If you change phones, ask Deskavo to reset it.</p>
      ) : setup ? (
        <form noValidate onSubmit={confirm} className="space-y-4">
          <MfaSecret secret={setup.secret} uri={setup.uri} />
          <Field id="mfa-enroll-code" label="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} error={error} onChange={(e) => setCode(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy}>
              Turn on
            </Button>
            <Button variant="secondary" onClick={() => setSetup(null)} disabled={busy}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <>
          <p className="text-sm text-text-2">Off. Add a code from an authenticator app to each sign-in, so a stolen password is not enough.</p>
          <Button variant="secondary" className="mt-3" loading={busy} onClick={start}>
            Turn on two-step sign-in
          </Button>
        </>
      )}
    </Card>
  )
}
