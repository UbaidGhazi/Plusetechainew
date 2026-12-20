import { useEffect, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { loginSchema, mfaSchema, resetRequestSchema } from '@pulse/shared'
import { Button, Field } from '../components/ui/index.js'
import { api, ApiError } from '../lib/apiClient.js'
import { useSignedIn } from '../lib/auth.jsx'
import { cx } from '../lib/cx.js'
import { MfaSecret } from '../features/mfa/MfaSecret.jsx'

// /login (spec 7, 11): one form for everyone. Email and password, then the MFA code for enrolled
// users (or, for an admin or lead staff account without MFA, setting it up first), and a reset link. Wrong credentials get one generic message and the card shakes once.
// The server decides the role; after sign-in the route guard sends the user back to the page they
// asked for, or to their home (/admin, /leads or /app). The tab chosen limits which roles may sign in.

/**
 * Sign-in tabs (?as=business|lead|admin). Each lets in only its own roles (the API checks, see
 * SIGN_IN_PORTALS): Business for owners and their staff, Lead staff, and Admin for Deskavo admins.
 */
const ENTRIES = [
  { key: 'business', label: 'Business', intro: 'Sign in to see your leads, calls and usage.' },
  { key: 'lead', label: 'Lead staff', intro: 'Sign in to the lead panel to follow up demo requests and enquiries.' },
  { key: 'admin', label: 'Admin', intro: 'Sign in to the admin panel. You will be asked for a code from your authenticator app.' },
]

const COPY = {
  expired: 'Your session ended. Sign in again to continue.',
  suspended: 'This account is suspended. Contact Deskavo support to restore access.',
  network: 'We could not reach the server. Check your connection and try again.',
  resetSent: 'If an account uses that email, we have sent it a link to reset the password. The link can take a few minutes to arrive.',
}

function messageFor(err) {
  if (err instanceof ApiError && err.body?.error?.message && err.status < 500) return err.body.error.message
  return COPY.network
}

function Alert({ tone = 'danger', children }) {
  return (
    <p
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cx(
        'a-fade mb-4 rounded-control px-3 py-2 text-sm',
        tone === 'danger' ? 'bg-danger-bg text-danger' : 'bg-blue-tint text-blue-ink',
      )}
    >
      {children}
    </p>
  )
}

export default function Login() {
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const entry = ENTRIES.find((e) => e.key === params.get('as')) ?? ENTRIES[0]
  const signedIn = useSignedIn()
  const [step, setStep] = useState('password') // password | mfa | setup | reset | resetSent
  const [setup, setSetup] = useState(null) // { secret, uri } while setting up MFA
  const [notice, setNotice] = useState(() => {
    const reason = location.state?.reason
    return reason ? { tone: reason === 'suspended' ? 'danger' : 'info', text: COPY[reason] } : null
  })
  const [shakes, setShakes] = useState(0)
  const cardRef = useRef(null)
  const headingRef = useRef(null)

  const passwordForm = useForm({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } })
  const mfaForm = useForm({ resolver: zodResolver(mfaSchema), defaultValues: { code: '' } })
  const resetForm = useForm({ resolver: zodResolver(resetRequestSchema), defaultValues: { email: '' } })

  // Each step moves focus: the code field for MFA, the email field for reset, the heading when done.
  // A tick later, so the submit that changed the step has finished updating the form first.
  useEffect(() => {
    const id = setTimeout(() => {
      if (step === 'mfa') mfaForm.setFocus('code')
      else if (step === 'setup') headingRef.current?.focus()
      else if (step === 'reset') resetForm.setFocus('email')
      else if (step === 'resetSent') headingRef.current?.focus()
    })
    return () => clearTimeout(id)
  }, [step, mfaForm, resetForm])

  // Shake the whole card once per failed sign-in (spec 7: "Wrong credentials: shake once").
  useEffect(() => {
    const el = cardRef.current
    if (!shakes || !el) return
    el.classList.remove('a-error')
    void el.offsetWidth
    el.classList.add('a-error')
  }, [shakes])

  const submitPassword = passwordForm.handleSubmit(async (values) => {
    setNotice(null)
    try {
      // The tab decides who may sign in here (the API checks): Admin only admins, and so on.
      const result = await api('/auth/login', { method: 'POST', body: { ...values, portal: entry.key } })
      if (result.mfaRequired) {
        passwordForm.resetField('password')
        setStep('mfa')
      } else if (result.mfaSetup) {
        passwordForm.resetField('password')
        setSetup(result.mfaSetup)
        setStep('setup')
      } else signedIn(result)
    } catch (err) {
      setNotice({ tone: 'danger', text: messageFor(err) })
      if (err.status === 401) {
        passwordForm.resetField('password')
        setShakes((n) => n + 1)
      }
    }
  })

  const submitCode = mfaForm.handleSubmit(async (values) => {
    setNotice(null)
    try {
      signedIn(await api(step === 'setup' ? '/auth/mfa/setup' : '/auth/mfa', { method: 'POST', body: values }))
    } catch (err) {
      const fieldError = err instanceof ApiError ? err.body?.error?.fieldErrors?.code?.[0] : null
      if (fieldError) {
        mfaForm.resetField('code')
        mfaForm.setError('code', { message: fieldError }, { shouldFocus: true })
        return
      }
      const message = messageFor(err)
      if (err.status === 401 && /timed out/i.test(message)) {
        // The challenge is used up or expired: start again from the password.
        mfaForm.reset()
        setStep('password')
        setNotice({ tone: 'danger', text: message })
        passwordForm.setFocus('password')
      } else if (err.status === 401) {
        mfaForm.resetField('code')
        mfaForm.setError('code', { message }, { shouldFocus: true })
      } else setNotice({ tone: 'danger', text: message })
    }
  })

  const submitReset = resetForm.handleSubmit(async (values) => {
    setNotice(null)
    try {
      await api('/auth/reset', { method: 'POST', body: values })
      setStep('resetSent')
    } catch (err) {
      setNotice({ tone: 'danger', text: messageFor(err) })
    }
  })

  const goTo = (next) => {
    setNotice(null)
    setStep(next)
    if (next === 'password') setTimeout(() => passwordForm.setFocus('email'))
  }

  const titles = { password: 'Sign in', mfa: 'Enter your code', setup: 'Set up two-step sign-in', reset: 'Reset your password', resetSent: 'Check your email' }
  const pe = passwordForm.formState.errors
  const busy =
    passwordForm.formState.isSubmitting || mfaForm.formState.isSubmitting || resetForm.formState.isSubmitting

  return (
    <div className="grid place-items-center py-6 sm:py-12">
      <div
        ref={cardRef}
        onAnimationEnd={(e) => e.target === cardRef.current && cardRef.current.classList.remove('a-error')}
        className="w-full max-w-sm"
      >
        <section aria-labelledby="login-title" className="login-card a-dialog relative isolate overflow-hidden rounded-[20px] p-6 sm:p-8">
          <div aria-hidden="true" className="price-wash price-lilac pointer-events-none absolute inset-x-0 top-0 -z-10 h-40" />
          <span aria-hidden="true" className="price-glass relative mb-5 grid size-11 place-items-center rounded-[12px]">
            <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <rect x="4" y="8.5" width="12" height="8.5" rx="2" />
              <path d="M7 8.5V6.5a3 3 0 0 1 6 0v2" />
            </svg>
          </span>
          <h1 id="login-title" ref={headingRef} tabIndex={-1} className="relative font-display text-2xl font-semibold text-text-strong outline-none">
            {titles[step]}
          </h1>
          <div className="relative mt-2 mb-6 text-sm text-text-2">
            {step === 'password' && entry.intro}
            {step === 'mfa' && 'Enter the 6-digit code from your authenticator app.'}
            {step === 'setup' && 'Your account needs a code from an authenticator app each time you sign in. Set it up once now.'}
            {step === 'reset' && 'Enter your email and we will send you a link to choose a new password.'}
          </div>

          {step === 'password' && (
            <div role="group" aria-label="Signing in as" className="relative mb-5 grid grid-cols-3 gap-1 rounded-control bg-soft-2 p-1">
              {ENTRIES.map((e) => (
                <button
                  key={e.key}
                  type="button"
                  aria-pressed={e.key === entry.key}
                  onClick={() => setParams(e.key === 'business' ? {} : { as: e.key }, { replace: true, state: location.state })}
                  className={cx(
                    'a-colors min-h-11 rounded-[8px] px-2 text-xs font-medium focus-visible:outline-2 focus-visible:outline-blue sm:text-sm',
                    e.key === entry.key ? 'bg-page text-text-strong shadow-[0_1px_2px_rgb(16_17_18/0.08)]' : 'text-text-2 hover:text-text',
                  )}
                >
                  {e.label}
                </button>
              ))}
            </div>
          )}

          {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}

          {step === 'password' && (
            <form noValidate onSubmit={submitPassword} className="space-y-4">
              <Field id="login-email" label="Email" type="email" autoComplete="username" error={pe.email?.message} {...passwordForm.register('email')} />
              <Field
                id="login-password"
                label="Password"
                type="password"
                autoComplete="current-password"
                error={pe.password?.message}
                {...passwordForm.register('password')}
              />
              <Button type="submit" loading={passwordForm.formState.isSubmitting} className="w-full justify-center">
                {passwordForm.formState.isSubmitting ? 'Signing in…' : 'Sign in'}
              </Button>
              <button type="button" onClick={() => goTo('reset')} className="min-h-11 text-sm font-medium text-blue-ink underline-offset-4 hover:underline">
                Forgot your password?
              </button>
              <p className="border-t border-line-1 pt-4 text-xs text-text-2">
                One sign-in for everyone. Your account decides which dashboard opens.
              </p>
            </form>
          )}

          {(step === 'mfa' || step === 'setup') && (
            <form noValidate onSubmit={submitCode} className="a-menu space-y-4">
              {step === 'setup' && setup && <MfaSecret secret={setup.secret} uri={setup.uri} />}
              <Field
                id="login-code"
                label="6-digit code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                error={mfaForm.formState.errors.code?.message}
                shakeKey={mfaForm.formState.submitCount}
                {...mfaForm.register('code')}
              />
              <Button type="submit" loading={mfaForm.formState.isSubmitting} className="w-full justify-center">
                {mfaForm.formState.isSubmitting ? 'Checking…' : step === 'setup' ? 'Turn on and sign in' : 'Verify and sign in'}
              </Button>
              <button type="button" onClick={() => goTo('password')} disabled={busy} className="min-h-11 text-sm font-medium text-blue-ink underline-offset-4 hover:underline">
                Use a different account
              </button>
            </form>
          )}

          {step === 'reset' && (
            <form noValidate onSubmit={submitReset} className="a-menu space-y-4">
              <Field id="reset-email" label="Email" type="email" autoComplete="username" error={resetForm.formState.errors.email?.message} {...resetForm.register('email')} />
              <Button type="submit" loading={resetForm.formState.isSubmitting} className="w-full justify-center">
                {resetForm.formState.isSubmitting ? 'Sending…' : 'Send reset link'}
              </Button>
              <button type="button" onClick={() => goTo('password')} className="min-h-11 text-sm font-medium text-blue-ink underline-offset-4 hover:underline">
                Back to sign in
              </button>
            </form>
          )}

          {step === 'resetSent' && (
            <div className="a-fade space-y-4">
              <p role="status" className="text-sm text-text">{COPY.resetSent}</p>
              <Button variant="secondary" onClick={() => goTo('password')} className="w-full justify-center">
                Back to sign in
              </Button>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
