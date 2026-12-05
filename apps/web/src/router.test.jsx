import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from './lib/auth.jsx'
import { routes } from './router.jsx'

function renderAt(path, user = null) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthProvider user={user}>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  )
  return router
}

const heading = (name) => screen.findByRole('heading', { level: 1, name })

describe('routes', () => {
  it('redirects / to /subscriptions', async () => {
    const router = renderAt('/')
    expect(await heading(/Answer every inquiry/)).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/subscriptions')
  })

  it('shows the Not found page for unknown paths', async () => {
    renderAt('/nope/never')
    expect(await heading('Page not found')).toBeInTheDocument()
  })

  it('sends signed-out visitors from dashboard routes to /login', async () => {
    const router = renderAt('/app/leads')
    expect(await heading('Sign in')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
  })

  it('redirects signed-in staff away from /login', async () => {
    renderAt('/login', { role: 'staff' })
    expect(await heading('Leads')).toBeInTheDocument()
  })

  it.each([
    ['/app/leads', 'Leads'],
    ['/app/leads/abc', 'Lead detail'],
    ['/app/usage', 'Usage'],
  ])('lets staff open %s', async (path, title) => {
    renderAt(path, { role: 'staff' })
    expect(await heading(title)).toBeInTheDocument()
  })

  it('keeps staff out of admin routes', async () => {
    const router = renderAt('/admin/tenants', { role: 'staff' })
    expect(await heading('Leads')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/app/leads')
  })

  it.each([
    ['/admin/tenants', 'Tenants'],
    ['/admin/tenants/t1', 'Tenant'],
    ['/admin/activity', 'Activity log'],
    ['/app/leads', 'Leads'],
  ])('lets admins open %s', async (path, title) => {
    renderAt(path, { role: 'admin' })
    expect(await heading(title)).toBeInTheDocument()
  })
})
