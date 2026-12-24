import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/apiClient.js'

// Server data for the lead tracker (docs/api.md, "Leads"). Every list is already limited by the
// API to the user's businesses; nothing here filters for permission.

export const LIST_PARAMS = ['tab', 'status', 'owner', 'channel', 'businessId', 'q', 'page']

/** Query string from the page's URL params, keeping only what GET /api/leads understands. */
export function leadQueryString(searchParams, { page = true } = {}) {
  const out = new URLSearchParams()
  for (const key of LIST_PARAMS) {
    const value = searchParams.get(key)
    if (value && (page || key !== 'page')) out.set(key, value)
  }
  return out.toString()
}

export function useLeads(searchParams) {
  const qs = leadQueryString(searchParams)
  return useQuery({
    queryKey: ['leads', 'list', qs],
    queryFn: () => api(`/leads${qs ? `?${qs}` : ''}`),
    placeholderData: keepPreviousData,
  })
}

/** One column of the board: this status, with the page's other filters. */
export function useLeadColumn(searchParams, status) {
  const params = new URLSearchParams(searchParams)
  for (const key of ['tab', 'page']) params.delete(key)
  params.set('status', status)
  return useLeads(params)
}

export const useLead = (id) => useQuery({ queryKey: ['leads', 'one', id], queryFn: () => api(`/leads/${id}`) })
export const useNotes = (id) => useQuery({ queryKey: ['leads', 'notes', id], queryFn: () => api(`/leads/${id}/notes`) })
export const useHistory = (id) => useQuery({ queryKey: ['leads', 'history', id], queryFn: () => api(`/leads/${id}/history`) })
export const useMembers = () => useQuery({ queryKey: ['members'], queryFn: () => api('/members'), staleTime: 5 * 60_000 })

/** After any change to a lead, refresh the lists, tiles and that lead's history. */
function useRefreshLead() {
  const queryClient = useQueryClient()
  return (lead) => {
    if (lead) queryClient.setQueryData(['leads', 'one', lead.id], lead)
    queryClient.invalidateQueries({ queryKey: ['leads', 'list'] })
    if (lead) queryClient.invalidateQueries({ queryKey: ['leads', 'history', lead.id] })
  }
}

export function usePatchLead(id) {
  const refresh = useRefreshLead()
  return useMutation({
    mutationFn: (patch) => api(`/leads/${id}`, { method: 'PATCH', body: patch }),
    onSuccess: refresh,
  })
}

export function useCreateLead() {
  const refresh = useRefreshLead()
  return useMutation({
    mutationFn: (body) => api('/leads', { method: 'POST', body }),
    onSuccess: refresh,
  })
}

export function useAddNote(id) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body) => api(`/leads/${id}/notes`, { method: 'POST', body: { body } }),
    onSuccess: (note) => queryClient.setQueryData(['leads', 'notes', id], (old = []) => [...old, note]),
  })
}
