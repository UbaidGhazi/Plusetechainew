import { Navigate, Outlet, useLocation } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth, homeFor, SIGNED_OUT_REASON_KEY } from './auth.jsx'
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
  const { user, isLoading, isError, refetch } = useAuth()
  const location = useLocation()
  const queryClient = useQueryClient()
  if (isLoading) return <PageLoading />
  if (isError) return <SessionCheckFailed retry={refetch} />
  if (!user) {
    const reason = queryClient.getQueryData(SIGNED_OUT_REASON_KEY) ?? null
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search, reason }} />
  }
  if (!roles.includes(user.role)) return <Navigate to={homeFor(user)} replace />
  return <Outlet />
}

/** On /login: once signed in, go back to the page the user asked for, or to their home page. */
export function RedirectIfSignedIn() {
  const { user, isLoading } = useAuth()
  const location = useLocation()
  if (isLoading) return <PageLoading />
  if (user) {
    const from = location.state?.from
    const safe = typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') && !from.startsWith('/login')
    return <Navigate to={safe ? from : homeFor(user)} replace />
  }
  return <Outlet />
}
