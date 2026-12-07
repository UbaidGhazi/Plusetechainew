import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ME_KEY } from './lib/auth.jsx'
import { routes } from './router.jsx'

const meFor = (role) => ({
  user: { id: crypto.randomUUID(), name: 'Test User', email: 'test@example.test', role },
  tenant: role === 'admin' ? null : { id: crypto.randomUUID(), name: 'Harbour Group', status: 'active' },
  businesses: [{ id: crypto.randomUUID(), name: 'Harbour Business A', timeZone: 'America/Toronto' }],
})

// The signed-in user comes from GET /api/me; here it is put straight into the query cache.
function renderAt(path, role = null) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })
  client.setQueryData(ME_KEY, role ? meFor(role) : null)
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

const heading = (name) => screen.findByRole('heading', { level: 1, name })

describe('routes', () => {
  it('redirects / to /subscriptions', async () => {
    const router = renderAt('/')
    expect(await heading(/Stop losing customers/)).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/subscriptions')
  })

  it('shows the Not found page for unknown paths', async () => {
    renderAt('/nope/never')
    expect(await heading('Page not found')).toBeInTheDocument()
  })

  it.each([
    ['/solutions', 'Three ways to stop losing leads.'],
    ['/solutions/ai-receptionist', 'AI Receptionist'],
    ['/solutions/website-lead-desk', 'Website Lead Desk'],
    ['/solutions/whatsapp-lead-desk', 'WhatsApp Lead Desk Care'],
  ])('opens %s for signed-out visitors', async (path, title) => {
    renderAt(path)
    expect(await heading(title)).toBeInTheDocument()
  })

  it('shows Not found for an unknown solution', async () => {
    renderAt('/solutions/nope')
    expect(await heading('Page not found')).toBeInTheDocument()
  })

  it.each([
    ['/solutions/whatsapp-lead-desk/demo', 'WhatsApp Lead Desk demo'],
    ['/solutions/website-lead-desk/demo', 'Website Lead Desk demo'],
  ])('opens the demo page %s', async (path, title) => {
    renderAt(path)
    expect(await heading(title)).toBeInTheDocument()
  })

  it('shows Not found for a demo of an unknown solution', async () => {
    renderAt('/solutions/nope/demo')
    expect(await heading('Page not found')).toBeInTheDocument()
  })

  it('sends signed-out visitors from dashboard routes to /login', async () => {
    const router = renderAt('/app/leads')
    expect(await heading('Sign in')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
  })

  it('redirects signed-in staff away from /login', async () => {
    renderAt('/login', 'staff')
    expect(await heading('Leads')).toBeInTheDocument()
  })

  it.each([
    ['/app/leads', 'Leads'],
    ['/app/usage', 'Usage'],
  ])('lets staff open %s', async (path, title) => {
    renderAt(path, 'staff')
    expect(await heading(title)).toBeInTheDocument()
  })

  it('opens a lead as a dialog over the list', async () => {
    renderAt('/app/leads/abc', 'staff')
    expect(await screen.findByRole('dialog', { name: 'Lead' })).toBeInTheDocument()
  })

  it('keeps staff out of admin routes', async () => {
    const router = renderAt('/admin/tenants', 'staff')
    expect(await heading('Leads')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/app/leads')
  })

  it.each([
    ['/admin/tenants', 'Tenants'],
    ['/admin/tenants/t1', 'Tenant'],
    ['/admin/activity', 'Activity log'],
    ['/app/leads', 'Leads'],
  ])('lets admins open %s', async (path, title) => {
    renderAt(path, 'admin')
    expect(await heading(title)).toBeInTheDocument()
  })
})
