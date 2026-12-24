import { Navigate, Outlet, useLocation } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth, homeFor, SIGNED_OUT_REASON_KEY } from './auth.jsx'
import { firstPageFor } from './dashPrefs.js'
import { PageLoading } from '../components/ui/PageLoading.jsx'
import { ErrorState } from '../components/ui/States.jsx'

// Route guards improve the experience only. The API checks session, role and business on every request.

function SessionCheckFailed({ retry }) {
  return (
    <main id="main" className="mx-auto max-w-md p-8">
      <ErrorState
        title="We could not check your sign-in"
        message="Check your connection and try again."
        action={{ label: 'Try again', onClick: () => retry() }}
      />
    </main>
  )
}

export function RequireRole({ roles }) {
  const { me, user, isLoading, isError, refetch } = useAuth()
  const location = useLocation()
  const queryClient = useQueryClient()
  if (isLoading) return <PageLoading />
  if (isError) return <SessionCheckFailed retry={refetch} />
  if (!user) {
    const reason = queryClient.getQueryData(SIGNED_OUT_REASON_KEY) ?? null
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search, reason }} />
  }
  if (!roles.includes(user.role)) return <Navigate to={homeFor(me)} replace />
  return <Outlet />
}

/**
 * An /app screen the person's plan and role open (me.screens, from the server). Anything else is
 * "not found", the same answer the API gives, so a URL never tells anyone what a plan hides.
 */
export function RequireScreen({ screen }) {
  const { me } = useAuth()
  if (me?.tenant?.status === 'onboarding' && me.user.role === 'owner') return <Navigate to="/app/setup" replace />
  if (!me?.screens?.includes(screen)) return <ScreenNotFound />
  return <Outlet />
}

function ScreenNotFound() {
  return (
    <section>
      <h1 className="text-2xl font-semibold text-text-strong">Page not found</h1>
      <p className="mt-2 text-text-2">This page does not exist or has moved.</p>
    </section>
  )
}

/** /app/setup: only while the account is setting up; afterwards it is the dashboard. */
export function RequireOnboarding() {
  const { me } = useAuth()
  if (me?.tenant?.status !== 'onboarding' || me.user.role !== 'owner') return <Navigate to={homeFor(me)} replace />
  return <Outlet />
}

/** On /login: once signed in, go back to the page the user asked for, or to their home page. */
export function RedirectIfSignedIn() {
  const { me, user, isLoading } = useAuth()
  const location = useLocation()
  if (isLoading) return <PageLoading />
  if (user) {
    const from = location.state?.from
    const safe = typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') && !from.startsWith('/login')
    return <Navigate to={safe ? from : firstPageFor(me, homeFor(me))} replace />
  }
  return <Outlet />
}
