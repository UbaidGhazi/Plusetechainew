import { QueryClient } from '@tanstack/react-query'
import { onUnauthorized } from './apiClient.js'
import { ME_KEY, signOutLocally } from './auth.jsx'

export function createQueryClient() {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Do not retry client errors (4xx); retry other failures twice.
        retry: (count, error) => (error?.status >= 400 && error?.status < 500 ? false : count < 2),
      },
    },
  })
  // A session that expires (or an account suspended) mid-use: drop cached data and go to /login,
  // which explains why. Ignored while signed out, e.g. the first GET /api/me.
  onUnauthorized((err) => {
    if (!client.getQueryData(ME_KEY)) return
    signOutLocally(client, err.code === 'account_suspended' ? 'suspended' : 'expired')
  })
  return client
}

export const queryClient = createQueryClient()
