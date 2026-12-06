import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/apiClient.js'

// Server data for usage and the admin screens (docs/api.md, "Tenant and usage" and "Admin").
// The API decides who may see what; nothing here filters for permission.

/** Query string for GET /api/usage; `format` is added by the export link. */
export function usageQueryString({ cycle = 'current', businessId = '' } = {}, extra = {}) {
  const qs = new URLSearchParams()
  if (cycle && cycle !== 'current') qs.set('cycle', cycle)
  if (businessId) qs.set('businessId', businessId)
  for (const [k, v] of Object.entries(extra)) qs.set(k, v)
  return qs.toString()
}

export function useUsage(filters) {
  const qs = usageQueryString(filters)
  return useQuery({ queryKey: ['usage', qs], queryFn: () => api(`/usage${qs ? `?${qs}` : ''}`), placeholderData: keepPreviousData })
}

export const useTenants = () => useQuery({ queryKey: ['admin', 'tenants'], queryFn: () => api('/admin/tenants') })
export const useTenant = (id) => useQuery({ queryKey: ['admin', 'tenant', id], queryFn: () => api(`/admin/tenants/${id}`) })
export const useFaqs = (businessId) =>
  useQuery({ queryKey: ['admin', 'faqs', businessId], queryFn: () => api(`/admin/businesses/${businessId}/faqs`) })

export function useActivity({ level = '', tenantId = '', page = 1 }) {
  const qs = new URLSearchParams()
  if (level) qs.set('level', level)
  if (tenantId) qs.set('tenantId', tenantId)
  if (page > 1) qs.set('page', String(page))
  const s = qs.toString()
  return useQuery({ queryKey: ['admin', 'activity', s], queryFn: () => api(`/admin/activity${s ? `?${s}` : ''}`), placeholderData: keepPreviousData })
}

/** After any admin change: the tenant, the list, usage (channel states) and the log are stale. */
function useAdminMutation(mutationFn, tenantId) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: () => {
      if (tenantId) queryClient.invalidateQueries({ queryKey: ['admin', 'tenant', tenantId] })
      queryClient.invalidateQueries({ queryKey: ['admin', 'tenants'] })
      queryClient.invalidateQueries({ queryKey: ['admin', 'activity'] })
      queryClient.invalidateQueries({ queryKey: ['usage'] })
    },
  })
}

export const useCreateTenant = () => useAdminMutation((body) => api('/admin/tenants', { method: 'POST', body }))
export const useTenantStatus = (tenantId) =>
  useAdminMutation((body) => api(`/admin/tenants/${tenantId}/status`, { method: 'POST', body }), tenantId)
export const useUpdateBusiness = (tenantId) =>
  useAdminMutation(({ id, ...body }) => api(`/admin/businesses/${id}`, { method: 'PATCH', body }), tenantId)
export const useUpdateRouting = (tenantId) =>
  useAdminMutation(({ id, ...body }) => api(`/admin/businesses/${id}/routing`, { method: 'PATCH', body }), tenantId)
export const useUpdateChannel = (tenantId) =>
  useAdminMutation(({ id, ...body }) => api(`/admin/channels/${id}`, { method: 'PATCH', body }), tenantId)

export function usePublishFaqs(businessId) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body) => api(`/admin/businesses/${businessId}/faqs`, { method: 'PUT', body }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'faqs', businessId] })
      queryClient.invalidateQueries({ queryKey: ['admin', 'activity'] })
    },
  })
}
