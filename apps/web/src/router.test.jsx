import { describe, it, expect } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ME_KEY } from './lib/auth.jsx'
import { routes } from './router.jsx'

const HOMES = { admin: '/admin', lead_staff: '/leads', owner: '/app', business_staff: '/app' }
const meFor = (role, screens = ['overview', 'leads', 'calls', 'usage']) => {
  const subscriber = role === 'owner' || role === 'business_staff'
  return {
    user: { id: crypto.randomUUID(), name: 'Test User', email: 'test@example.test', role },
    home: HOMES[role],
    tenant: subscriber ? { id: crypto.randomUUID(), name: 'Harbour Group', status: 'active' } : null,
    businesses: [{ id: crypto.randomUUID(), name: 'Harbour Business A', timeZone: 'America/Toronto', planCode: 'ai_receptionist', screens: subscriber ? screens : [] }],
    screens: subscriber ? screens : [],
  }
}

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

// jsdom has no scrollIntoView; pages opened at a #section call it.
Element.prototype.scrollIntoView ??= () => {}

describe('routes', () => {
  it('shows the landing page at /, also for its old address /subscriptions', async () => {
    const router = renderAt('/subscriptions?utm_source=x#faq')
    expect(await heading(/Never miss a customer/)).toBeInTheDocument()
    expect(router.state.location).toMatchObject({ pathname: '/', search: '?utm_source=x', hash: '#faq' })
  })

  it('shows the Not found page for unknown paths', async () => {
    renderAt('/nope/never')
    expect(await heading('Page not found')).toBeInTheDocument()
  })

  it.each([
    ['/assistants', 'Eight assistants for your business.'],
    ['/growthos', 'From first click to booked job.'],
  ])('opens %s for signed-out visitors', async (path, title) => {
    renderAt(path)
    expect(await heading(title)).toBeInTheDocument()
  })

  it.each([
    ['/solutions', ''],
    ['/solutions/ai-receptionist', '#ai-receptionist'],
    ['/solutions/whatsapp-lead-desk', '#whatsapp-lead-desk'],
    ['/solutions/nope', ''],
  ])('sends the old product page %s to the assistants page', async (path, hash) => {
    const router = renderAt(path)
    expect(await heading('Eight assistants for your business.')).toBeInTheDocument()
    expect(router.state.location).toMatchObject({ pathname: '/assistants', hash })
  })

  it.each(['/solutions/whatsapp-lead-desk/demo', '/solutions/website-lead-desk/demo', '/solutions/nope/demo'])('sends the old demo page %s to the one demos page', async (path) => {
    const router = renderAt(path)
    expect(await heading('Talk to Deskavo. Right here.')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/demos')
  })

  it('sends signed-out visitors from dashboard routes to /login', async () => {
    const router = renderAt('/app/leads')
    expect(await heading('Sign in')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
  })

  it.each([
    ['admin', '/admin', 'Overview'],
    ['lead_staff', '/leads', 'Leads'],
    ['owner', '/app', 'Overview'],
    ['business_staff', '/app', 'Overview'],
  ])('sends signed-in %s from /login to their home', async (role, path, title) => {
    const router = renderAt('/login', role)
    expect(await heading(title)).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(path)
  })

  it.each([
    ['/app/leads', 'Leads'],
    ['/app/usage', 'Usage'],
    ['/app/calls', 'Calls'],
  ])('lets a subscriber open %s when the plan has it', async (path, title) => {
    renderAt(path, 'owner')
    expect(await heading(title)).toBeInTheDocument()
  })

  it('shows "not found" for a screen outside the plan, without leaving the URL', async () => {
    const router = renderAt('/app/chat-widget', 'owner')
    expect(await heading('Page not found')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/app/chat-widget')
  })

  it.each([['/app/leads/abc'], ['/leads/abc']])('opens a lead as a dialog over the list at %s', async (path) => {
    renderAt(path, path.startsWith('/app') ? 'owner' : 'lead_staff')
    expect(await screen.findByRole('dialog', { name: 'Lead' })).toBeInTheDocument()
  })

  it.each([
    ['owner', '/admin/tenants', '/app'],
    ['owner', '/leads', '/app'],
    ['business_staff', '/admin/activity', '/app'],
    ['business_staff', '/leads', '/app'],
    ['lead_staff', '/admin/tenants', '/leads'],
    ['lead_staff', '/app/leads', '/leads'],
    ['admin', '/app/leads', '/admin'],
    ['admin', '/leads', '/admin'],
  ])('sends %s from %s to their own home', async (role, path, home) => {
    const router = renderAt(path, role)
    await waitFor(() => expect(router.state.location.pathname.startsWith(home)).toBe(true))
  })

  it.each([
    ['/admin', 'Overview'],
    ['/admin/approvals', 'Approvals'],
    ['/admin/plans', 'Plans and pricing'],
    ['/admin/usage', 'Usage'],
    ['/admin/tenants', 'Tenants'],
    ['/admin/tenants/t1', 'Tenant'],
    ['/admin/activity', 'Activity log'],
    ['/admin/leads', 'Leads'],
  ])('lets admins open %s', async (path, title) => {
    renderAt(path, 'admin')
    expect(await heading(title)).toBeInTheDocument()
  })
})
