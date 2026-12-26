import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/apiClient.js'

// Server data for the business dashboard (/api/app/*). The API decides who may see what: a
// screen outside the plan answers 404, so nothing here filters for permission.

const KEY = 'app'

export const useOverview = () => useQuery({ queryKey: [KEY, 'overview'], queryFn: () => api('/app/overview') })

export function useCalls({ businessId = '', page = 1 }) {
  const qs = new URLSearchParams()
  if (businessId) qs.set('businessId', businessId)
  if (page > 1) qs.set('page', String(page))
  const s = qs.toString()
  return useQuery({ queryKey: [KEY, 'calls', s], queryFn: () => api(`/app/calls${s ? `?${s}` : ''}`), placeholderData: keepPreviousData })
}

export const useChatWidget = () => useQuery({ queryKey: [KEY, 'chat-widget'], queryFn: () => api('/app/chat-widget') })
export const useBusinesses = () => useQuery({ queryKey: [KEY, 'businesses'], queryFn: () => api('/app/businesses') })
export const useBusiness = (id) => useQuery({ queryKey: [KEY, 'business', id], queryFn: () => api(`/app/businesses/${id}`) })
export const useAgents = () => useQuery({ queryKey: [KEY, 'agents'], queryFn: () => api('/app/agents') })
/** Just back from Stripe's page (paid): Stripe tells the server a moment later, so look again until it has. */
export const useBilling = (paid = false) =>
  useQuery({ queryKey: [KEY, 'billing'], queryFn: () => api('/app/billing'), refetchInterval: (query) => (paid && query.state.data && !query.state.data.account.paysByCard ? 3_000 : false) })
/** page: 'checkout' (pay by card) or 'portal' (the card and invoices). Leaves for Stripe's page. */
export const useCardPage = () => useMutation({ mutationFn: (page) => api(`/app/billing/${page}`, { method: 'POST', body: {} }), onSuccess: ({ url }) => window.location.assign(url) })
export const useTeam = () => useQuery({ queryKey: [KEY, 'team'], queryFn: () => api('/app/team') })
export const useSettings = () => useQuery({ queryKey: [KEY, 'settings'], queryFn: () => api('/app/settings') })
/** While a number is not linked, check every few seconds: a new QR code, or the link coming up. */
export const useWhatsApp = () =>
  useQuery({
    queryKey: [KEY, 'whatsapp'],
    queryFn: () => api('/app/whatsapp'),
    refetchInterval: (query) => (query.state.data?.items.some((n) => n.linkStatus !== 'connected') ? 4_000 : false),
  })

/** Any change here can show up on several screens, so every dashboard query is refreshed. */
function useAppMutation(mutationFn) {
  const queryClient = useQueryClient()
  return useMutation({ mutationFn, onSuccess: () => queryClient.invalidateQueries({ queryKey: [KEY] }) })
}

export const useUpdateHours = () => useAppMutation(({ id, ...body }) => api(`/app/businesses/${id}`, { method: 'PATCH', body }))
export const useChangeRequest = () => useAppMutation((body) => api('/app/change-requests', { method: 'POST', body }))
export const useInvite = () => useAppMutation((body) => api('/app/team', { method: 'POST', body }))
export const useRemoveMember = () => useAppMutation((id) => api(`/app/team/${id}`, { method: 'DELETE' }))
export const useUpdateSettings = () => useAppMutation((body) => api('/app/settings', { method: 'PATCH', body }))
export const useWhatsAppAssistant = () =>
  useAppMutation(({ businessId, assistant }) => api(`/app/whatsapp/${businessId}`, { method: 'PATCH', body: { assistant } }))

// Setup of a new account (step 6): only while the account is onboarding; otherwise 404.
export const useSetup = () => useQuery({ queryKey: [KEY, 'setup'], queryFn: () => api('/app/setup') })
export const useSubmitActivation = () => useAppMutation((body) => api('/app/activation', { method: 'POST', body }))
