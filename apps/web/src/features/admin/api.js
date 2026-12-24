import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/apiClient.js'

// Server data for usage and the admin screens (docs/api.md, "Tenant and usage" and "Admin").
// The API decides who may see what; nothing here filters for permission.

/** Query string for GET /api/usage; `format` is added by the export link. */
export function usageQueryString({ cycle = 'current', businessId = '', tenantId = '' } = {}, extra = {}) {
  const qs = new URLSearchParams()
  if (cycle && cycle !== 'current') qs.set('cycle', cycle)
  if (tenantId) qs.set('tenantId', tenantId)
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
      if (tenantId) queryClient.invalidateQueries({ queryKey: ['admin', 'access', tenantId] })
      queryClient.invalidateQueries({ queryKey: ['admin', 'overview'] })
      queryClient.invalidateQueries({ queryKey: ['admin', 'requests'] })
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] })
      queryClient.invalidateQueries({ queryKey: ['admin', 'plans'] })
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

// ---------- WhatsApp (plan Section 12, step 8) ----------

export const useWhatsAppNumbers = () => useQuery({ queryKey: ['admin', 'whatsapp'], queryFn: () => api('/admin/whatsapp') })
export function useAddWhatsApp(tenantId) {
  const queryClient = useQueryClient()
  const mutation = useAdminMutation(({ businessId, ...body }) => api(`/admin/businesses/${businessId}/whatsapp`, { method: 'POST', body }), tenantId)
  return { ...mutation, mutateAsync: async (v) => {
    const out = await mutation.mutateAsync(v)
    queryClient.invalidateQueries({ queryKey: ['admin', 'whatsapp'] })
    return out
  } }
}

// ---------- step 4: overview, dashboard access, approvals, plans, billing status, users ----------

export const useAdminOverview = () => useQuery({ queryKey: ['admin', 'overview'], queryFn: () => api('/admin/overview') })
/** The overview's counts for the menu and the bell, on every admin page; refreshed at most once a minute. */
export const useAttention = (enabled) => useQuery({ queryKey: ['admin', 'overview'], queryFn: () => api('/admin/overview'), enabled, staleTime: 60_000 })
export const useAccess = (tenantId) => useQuery({ queryKey: ['admin', 'access', tenantId], queryFn: () => api(`/admin/tenants/${tenantId}/access`) })
export const useUpdateSubscription = (tenantId) =>
  useAdminMutation(({ businessId, ...body }) => api(`/admin/businesses/${businessId}/subscription`, { method: 'PATCH', body }), tenantId)
export const useBillingStatus = (tenantId) => useAdminMutation((body) => api(`/admin/tenants/${tenantId}/billing`, { method: 'PATCH', body }), tenantId)

export const usePlanRequests = (status = 'pending') =>
  useQuery({ queryKey: ['admin', 'requests', 'plan', status], queryFn: () => api(`/admin/plan-requests?status=${status}`), placeholderData: keepPreviousData })
export const useDecidePlanRequest = () => useAdminMutation(({ id, ...body }) => api(`/admin/plan-requests/${id}/decision`, { method: 'POST', body }))
export const useChangeRequests = (status = 'pending') =>
  useQuery({ queryKey: ['admin', 'requests', status], queryFn: () => api(`/admin/change-requests?status=${status}`), placeholderData: keepPreviousData })
export const useDecideRequest = () => useAdminMutation(({ id, ...body }) => api(`/admin/change-requests/${id}/decision`, { method: 'POST', body }))

export const usePlans = () => useQuery({ queryKey: ['admin', 'plans'], queryFn: () => api('/admin/plans') })
export const useCreatePlanVersion = () => useAdminMutation(({ code, ...body }) => api(`/admin/plans/${code}/versions`, { method: 'POST', body }))

export function useUsers({ q = '', role = '' } = {}) {
  const qs = new URLSearchParams()
  if (q) qs.set('q', q)
  if (role) qs.set('role', role)
  const s = qs.toString()
  return useQuery({ queryKey: ['admin', 'users', s], queryFn: () => api(`/admin/users${s ? `?${s}` : ''}`), placeholderData: keepPreviousData })
}
export const useCreateUser = () => useAdminMutation((body) => api('/admin/users', { method: 'POST', body }))
export const useUpdateUser = () => useAdminMutation(({ id, ...body }) => api(`/admin/users/${id}`, { method: 'PATCH', body }))
export const useResetMfa = () => useAdminMutation((id) => api(`/admin/users/${id}/reset-mfa`, { method: 'POST' }))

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
