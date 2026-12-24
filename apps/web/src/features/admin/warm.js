import { api } from '../../lib/apiClient.js'

// Gets an admin page ready before it is opened: its code and its main list, when the pointer rests
// on its menu link or the browser is idle. The keys are the ones the pages' own hooks use, so the
// page finds its data waiting. Anything that fails here is simply loaded by the page itself.
const PAGES = {
  '/admin': [() => import('../../pages/admin/Overview.jsx'), ['admin', 'overview'], '/admin/overview'],
  '/admin/leads': [() => import('../../pages/Leads.jsx'), ['leads', 'list', 'tab=open'], '/leads?tab=open'],
  '/admin/tenants': [() => import('../../pages/Tenants.jsx'), ['admin', 'tenants'], '/admin/tenants'],
  '/admin/agents': [() => import('../../pages/admin/Agents.jsx'), ['admin', 'agents'], '/admin/agents'],
  '/admin/agent': [() => import('../../pages/admin/Agent.jsx')],
  '/admin/whatsapp': [() => import('../../pages/admin/WhatsApp.jsx'), ['admin', 'whatsapp'], '/admin/whatsapp'],
  '/admin/voice': [() => import('../../pages/admin/VoiceAgent.jsx')],
  '/admin/plans': [() => import('../../pages/admin/Plans.jsx'), ['admin', 'plans'], '/admin/plans'],
  '/admin/usage': [() => import('../../pages/Usage.jsx'), ['usage', ''], '/usage'],
  '/admin/approvals': [() => import('../../pages/admin/Approvals.jsx'), ['admin', 'requests', 'plan', 'pending'], '/admin/plan-requests?status=pending'],
  '/admin/users': [() => import('../../pages/admin/Users.jsx'), ['admin', 'users', ''], '/admin/users'],
  '/admin/activity': [() => import('../../pages/Activity.jsx'), ['admin', 'activity', ''], '/admin/activity'],
}

export async function warmPage(queryClient, to) {
  const [code, queryKey, url] = PAGES[to] ?? []
  if (!code) return
  await Promise.allSettled([code(), queryKey && queryClient.prefetchQuery({ queryKey, queryFn: () => api(url) })])
}

/** The pages opened most, one after the other so the server is never busy with them. */
export async function warmMain(queryClient) {
  for (const to of ['/admin/leads', '/admin/tenants', '/admin/agents']) await warmPage(queryClient, to)
}
