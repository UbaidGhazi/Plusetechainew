import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ROLE_HOMES } from '@pulse/shared'
import { api, ApiError, resetCsrfToken } from './apiClient.js'

// Who is signed in comes from GET /api/me (the session is an HTTP-only cookie the code can't read).
// This drives the UI only: the API checks session, role and business on every request.

export const ME_KEY = ['me']
/** Why the user was sent to /login: 'expired' | 'suspended' | null. */
export const SIGNED_OUT_REASON_KEY = ['auth', 'signedOutReason']

export async function fetchMe() {
  try {
    return await api('/me')
  } catch (err) {
    if (err instanceof ApiError && (err.status === 401 || err.code === 'account_suspended')) return null
    throw err
  }
}

/** { me, user, isLoading, isError }. user is null when signed out. */
export function useAuth() {
  const query = useQuery({ queryKey: ME_KEY, queryFn: fetchMe, staleTime: 5 * 60_000, retry: 1 })
  return { me: query.data ?? null, user: query.data?.user ?? null, isLoading: query.isPending, isError: query.isError, refetch: query.refetch }
}

/** Stores the signed-in user after login or MFA, so the app does not need another round trip. */
export function useSignedIn() {
  const queryClient = useQueryClient()
  return (me) => {
    resetCsrfToken()
    queryClient.setQueryData(SIGNED_OUT_REASON_KEY, null)
    queryClient.setQueryData(ME_KEY, me)
  }
}

/** Ends the session on the server and drops every cached record from the browser. */
export function useSignOut() {
  const queryClient = useQueryClient()
  return async () => {
    try {
      await api('/auth/logout', { method: 'POST' })
    } catch {
      // Already signed out or offline: the local state is cleared either way.
    }
    signOutLocally(queryClient, null)
  }
}

/** Clears cached data and marks the user signed out; the route guards then show /login. */
export function signOutLocally(queryClient, reason) {
  resetCsrfToken()
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== ME_KEY[0] && q.queryKey[0] !== 'auth' })
  queryClient.setQueryData(SIGNED_OUT_REASON_KEY, reason)
  queryClient.setQueryData(ME_KEY, null)
}

/** Where a signed-in person works: the server's answer (/admin, /leads or /app). */
export const homeFor = (me) => me?.home ?? ROLE_HOMES[me?.user?.role] ?? '/login'
