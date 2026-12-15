import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/apiClient.js'

// Server data for /admin/agent: Deskavo's website agent (docs/agent.md, step 7). Admins only; the API checks.

export const useAgentInsights = (days) =>
  useQuery({ queryKey: ['admin', 'agent', 'insights', days], queryFn: () => api(`/admin/agent/insights?days=${days}`), placeholderData: keepPreviousData })

export const useAgentKnowledge = () => useQuery({ queryKey: ['admin', 'agent', 'knowledge'], queryFn: () => api('/admin/agent/knowledge') })

function useAgentMutation(mutationFn) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'agent'] })
      queryClient.invalidateQueries({ queryKey: ['admin', 'activity'] })
    },
  })
}

/** A new draft: the site's facts plus these added answers (the whole list, replacing the old draft). */
export const useSaveAgentDraft = () => useAgentMutation((answers) => api('/admin/agent/knowledge/drafts', { method: 'POST', body: { extra: answers } }))

export const usePublishAgentDraft = () => useAgentMutation((version) => api(`/admin/agent/knowledge/${version}/publish`, { method: 'POST', body: {} }))

export const useRetryAgentRequest = () => useAgentMutation((id) => api(`/admin/agent/requests/${id}/retry`, { method: 'POST', body: {} }))

export const searchAgentKnowledge = (q) => api(`/admin/agent/search?q=${encodeURIComponent(q)}`)
