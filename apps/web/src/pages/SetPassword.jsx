import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Button, Field, Skeleton } from '../components/ui/index.js'
import { api } from '../lib/apiClient.js'
import { useTitle } from '../lib/useTitle.js'

// /set-password?token=…: the page an invitation or reset email links to. The person chooses their
// password; the link then stops working and they sign in as usual. The API checks the link.

const MIN = 10

export default function SetPassword() {
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState(null)
  const link = useQuery({ queryKey: ['password-link', token], queryFn: () => api(`/auth/password?token=${encodeURIComponent(token)}`), retry: false, enabled: Boolean(token) })
  const save = useMutation({ mutationFn: () => api('/auth/password', { method: 'POST', body: { token, password } }) })
  const invite = link.data?.purpose === 'invite'
  useTitle(!token || link.isError ? 'Link expired' : invite ? 'Set your password' : 'Choose a new password')

  function submit(e) {
    e.preventDefault()
    if (password.length < MIN) return setError(`Use at least ${MIN} characters.`)
    if (password !== confirm) return setError('The two passwords do not match.')
    setError(null)
    save.mutate(undefined, { onError: (err) => setError(err?.body?.error?.fieldErrors?.password?.[0] ?? err?.message ?? 'Try again.') })
  }

  let body
  if (!token || link.isError) {
    body = (
      <>
        <h1 className="font-display text-2xl font-semibold text-text-strong">This link has expired</h1>
        <p className="mt-2 text-sm text-text-2">
          Links work once and expire. Ask for a new one with “Forgot your password?” on the sign-in page, or ask Deskavo to send your invitation again.
        </p>
        <Link to="/login" className="mt-5 inline-block text-sm font-medium text-blue-ink underline-offset-4 hover:underline">
          Go to sign in
        </Link>
      </>
    )
  } else if (link.isPending) {
    body = <Skeleton className="h-40" />
  } else if (save.isSuccess) {
    body = (
      <>
        <h1 className="font-display text-2xl font-semibold text-text-strong">Password saved</h1>
        <p className="mt-2 text-sm text-text-2">Sign in with {link.data.email} and your new password.</p>
        <Link to="/login" className="mt-5 inline-block rounded-pill bg-blue px-4 py-2.5 text-sm font-medium text-white">
          Sign in
        </Link>
      </>
    )
  } else {
    body = (
      <>
        <h1 className="font-display text-2xl font-semibold text-text-strong">{invite ? `Welcome, ${link.data.name}` : 'Choose a new password'}</h1>
        <p className="mt-2 text-sm text-text-2">
          {invite ? 'Choose a password for your Deskavo account.' : 'Choose a new password for your account.'} You sign in with <strong className="text-text">{link.data.email}</strong>.
        </p>
        <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
          <Field id="sp-password" label="Password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} help={`At least ${MIN} characters.`} />
          <Field id="sp-confirm" label="Type it again" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <Button type="submit" disabled={save.isPending} className="w-full">
            {save.isPending ? 'Saving…' : 'Save password'}
          </Button>
        </form>
      </>
    )
  }

  return (
    <div className="grid place-items-center py-6 sm:py-12">
      <section className="login-card relative isolate w-full max-w-sm overflow-hidden rounded-[20px] p-6 sm:p-8">
        <div aria-hidden="true" className="price-wash price-lilac pointer-events-none absolute inset-x-0 top-0 -z-10 h-40" />
        {body}
      </section>
    </div>
  )
}
