import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { QueryClientProvider } from '@tanstack/react-query'
import { setupServer } from 'msw/node'
import { http, HttpResponse } from 'msw'
import { routes } from './router.jsx'
import { queryClient } from './lib/queryClient.js'
import { api, resetCsrfToken } from './lib/apiClient.js'
import { createStore } from './mocks/store.js'
import { createHandlers } from './mocks/handlers.js'

// Sign-in, the route guards and the dashboard shell, against the mock API (same rules and
// messages as the real one; the API's own tests cover the server side).

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
beforeEach(() => {
  server.use(...createHandlers(createStore()))
  queryClient.clear()
  resetCsrfToken()
})
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function renderApp(path) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

const h1 = (name) => screen.findByRole('heading', { level: 1, name })

// Picks the sign-in tab that lets this account in (tab: null keeps the one shown).
const tabFor = (email) => (email.startsWith('admin@') ? 'Admin' : email.startsWith('sales@') ? 'Lead staff' : 'Business')
async function signIn(user, email, { code, tab = tabFor(email) } = {}) {
  const field = await screen.findByLabelText('Email')
  if (tab) await user.click(screen.getByRole('button', { name: tab }))
  await user.type(field, email)
  await user.type(screen.getByLabelText('Password'), 'demo')
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
  if (code) {
    await user.type(await screen.findByLabelText('6-digit code'), code)
    await user.click(screen.getByRole('button', { name: 'Verify and sign in' }))
  }
}

describe('/login', () => {
  it('shows one generic message for wrong details, clears the password and shakes the card', async () => {
    const user = userEvent.setup()
    renderApp('/login')
    await user.type(await screen.findByLabelText('Email'), 'a@harbour.test')
    await user.type(screen.getByLabelText('Password'), 'wrong')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('That email and password do not match')
    expect(screen.getByLabelText('Password')).toHaveValue('')
    expect(screen.getByRole('region', { name: 'Sign in' }).parentElement).toHaveClass('a-error')
  })

  it('each tab lets in only its own accounts: a business owner cannot use Admin or Lead staff', async () => {
    const user = userEvent.setup()
    const router = renderApp('/login?as=admin')
    expect(await screen.findByText(/Sign in to the admin panel/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Admin' })).toHaveAttribute('aria-pressed', 'true')
    await signIn(user, 'a@harbour.test', { tab: null })
    expect(await screen.findByRole('alert')).toHaveTextContent('This is a business account. Sign in on the Business tab.')
    expect(router.state.location.pathname).toBe('/login')

    await user.click(screen.getByRole('button', { name: 'Lead staff' }))
    expect(screen.getByText(/Sign in to the lead panel/)).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Email'))
    await user.clear(screen.getByLabelText('Password'))
    await signIn(user, 'a@harbour.test', { tab: null })
    expect(await screen.findByText('This is a business account. Sign in on the Business tab.')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')

    await user.click(screen.getByRole('button', { name: 'Business' }))
    await user.clear(screen.getByLabelText('Email'))
    await user.clear(screen.getByLabelText('Password'))
    await signIn(user, 'a@harbour.test', { tab: null })
    expect(await h1('Overview')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/app')
  })

  it('checks the fields before sending', async () => {
    const user = userEvent.setup()
    renderApp('/login')
    await user.click(await screen.findByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Enter your email address.')).toBeInTheDocument()
    expect(screen.getByText('Enter your password.')).toBeInTheDocument()
  })

  it('signs business staff in without MFA and opens their dashboard', async () => {
    const user = userEvent.setup()
    const router = renderApp('/login')
    await signIn(user, 'a@harbour.test')
    expect(await h1('Overview')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/app')
    expect(screen.getByTestId('workspace-name')).toHaveTextContent('Harbour Business A')
  })

  it('asks MFA users for a code, with focus on the code field', async () => {
    const user = userEvent.setup()
    const router = renderApp('/login')
    await signIn(user, 'admin@pulse.test')
    expect(await h1('Enter your code')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText('6-digit code')).toHaveFocus())

    await user.type(screen.getByLabelText('6-digit code'), '12')
    await user.click(screen.getByRole('button', { name: 'Verify and sign in' }))
    expect(await screen.findByText('Enter the 6-digit code.')).toBeInTheDocument()

    await user.clear(screen.getByLabelText('6-digit code'))
    await user.type(screen.getByLabelText('6-digit code'), '123456')
    await user.click(screen.getByRole('button', { name: 'Verify and sign in' }))
    expect(await h1('Overview')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/admin')
    expect(screen.getByTestId('workspace-name')).toHaveTextContent('Deskavo admin')
  })

  it('shows suspended accounts the support message', async () => {
    const user = userEvent.setup()
    renderApp('/login')
    await signIn(user, 'leo@maplegrove.test')
    expect(await screen.findByRole('alert')).toHaveTextContent('This account is suspended. Contact Deskavo support')
  })

  it('sends a reset link and says the same thing for any email', async () => {
    const user = userEvent.setup()
    renderApp('/login')
    await user.click(await screen.findByRole('button', { name: 'Forgot your password?' }))
    expect(await h1('Reset your password')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText('Email')).toHaveFocus())
    await user.type(screen.getByLabelText('Email'), 'nobody@example.test')
    await user.click(screen.getByRole('button', { name: 'Send reset link' }))
    await waitFor(async () => expect(await h1('Check your email')).toHaveFocus())
    expect(screen.getByRole('status')).toHaveTextContent('If an account uses that email')
  })

  it('returns to the page the user asked for after signing in', async () => {
    const user = userEvent.setup()
    const router = renderApp('/app/usage')
    expect(await h1('Sign in')).toBeInTheDocument()
    await signIn(user, 'a@harbour.test')
    expect(await h1('Usage')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/app/usage')
  })

  it('sends business staff who ask for an admin page to their own home after signing in', async () => {
    const user = userEvent.setup()
    const router = renderApp('/admin/tenants')
    await signIn(user, 'a@harbour.test')
    expect(await h1('Overview')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/app')
  })

  it('signs lead staff in to the lead panel, and keeps them out of /app', async () => {
    const user = userEvent.setup()
    const router = renderApp('/app/usage')
    await signIn(user, 'sales@pulse.test', { code: '123456' })
    expect(await h1('Leads')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/leads')
    expect(screen.getByTestId('workspace-name')).toHaveTextContent('Deskavo lead panel')
  })
})

describe('expired sessions', () => {
  it('returns to /login with a message when a request finds the session gone', async () => {
    const user = userEvent.setup()
    const router = renderApp('/login')
    await signIn(user, 'a@harbour.test')
    await h1('Overview')

    server.use(http.get('*/api/leads', () => HttpResponse.json({ error: { code: 'sign_in_required', message: 'Please sign in.' } }, { status: 401 })))
    await expect(api('/leads')).rejects.toMatchObject({ status: 401 })

    expect(await h1('Sign in')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Your session ended')
    expect(router.state.location.pathname).toBe('/login')
  })
})

describe('dashboard shell', () => {
  const navLinks = () => within(screen.getByRole('navigation', { name: 'Dashboard' })).getAllByRole('link').map((a) => a.textContent.replace(/\d+ open$/, '')) // without the counts

  it('shows business staff the day-to-day screens of their plan only', async () => {
    const user = userEvent.setup()
    renderApp('/login')
    await signIn(user, 'a@harbour.test')
    await h1('Overview')
    expect(navLinks()).toEqual(['Overview', 'Leads', 'Calls', 'Agents', 'Usage', 'Settings'])
    const nav = screen.getByRole('navigation', { name: 'Dashboard' })
    expect(within(nav).getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page')
  })

  it('shows an AI Receptionist owner Calls, Plan and billing and Team, but no Chat widget', async () => {
    const user = userEvent.setup()
    renderApp('/login')
    await signIn(user, 'both@harbour.test', { code: '123456' })
    await h1('Overview')
    expect(navLinks()).toEqual(['Overview', 'Leads', 'Calls', 'Businesses', 'Agents', 'Usage', 'Plan and billing', 'Team', 'Settings'])
  })

  it('shows a Website Lead Desk owner Chat widget but no Calls, and "not found" at /app/calls', async () => {
    const user = userEvent.setup()
    const router = renderApp('/app/calls')
    await signIn(user, 'staff@maplegrove.test')
    expect(await h1('Page not found')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/app/calls')
    expect(navLinks()).toContain('Chat widget')
    expect(navLinks()).not.toContain('Calls')
  })

  it('shows admins the admin panel links', async () => {
    const user = userEvent.setup()
    renderApp('/login')
    await signIn(user, 'admin@pulse.test', { code: '123456' })
    await h1('Overview')
    expect(navLinks()).toEqual(['Overview', 'Leads', 'Businesses', 'All agents', 'Website agent', 'WhatsApp', 'Voice agent', 'Plans', 'Usage', 'Approvals', 'Users', 'Activity'])
  })

  it('signs out from the account menu, sending the CSRF token', async () => {
    const seen = []
    server.events.on('request:start', ({ request }) => {
      if (request.url.endsWith('/api/auth/logout')) seen.push(request.headers.get('x-csrf-token'))
    })
    const user = userEvent.setup()
    const router = renderApp('/login')
    await signIn(user, 'a@harbour.test')
    await h1('Overview')
    await user.click(screen.getByRole('button', { name: /^Hana Lee\s*, account menu$/ }))
    expect(await screen.findByText('a@harbour.test')).toBeInTheDocument()
    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }))
    expect(await h1('Sign in')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/login')
    expect(seen).toEqual(['mock-csrf-token'])
    server.events.removeAllListeners()
  })

  it('opens the mobile drawer, closes it on Escape and returns focus', async () => {
    const user = userEvent.setup()
    renderApp('/login')
    await signIn(user, 'a@harbour.test')
    await h1('Overview')
    const open = screen.getByRole('button', { name: 'Open navigation' })
    await user.click(open)
    const drawer = await screen.findByRole('dialog', { name: 'Menu' })
    expect(within(drawer).getByRole('link', { name: 'Usage' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(open).toHaveFocus()
  })

  it('searches leads from the top bar', async () => {
    const user = userEvent.setup()
    const router = renderApp('/login')
    await signIn(user, 'a@harbour.test')
    await h1('Overview')
    await user.type(screen.getAllByRole('searchbox', { name: 'Search leads' })[0], 'roof{Enter}')
    await waitFor(() => expect(router.state.location.search).toBe('?q=roof'))
    expect(router.state.location.pathname).toBe('/app/leads')
  })
})

describe('the page an invitation links to', () => {
  it('saves the password of someone who is not signed in', async () => {
    const user = userEvent.setup()
    const saved = []
    server.use(
      http.get('*/api/auth/password', () => HttpResponse.json({ purpose: 'invite', email: 'new@example.test', name: 'New Person' })),
      http.post('*/api/auth/password', async ({ request }) => {
        saved.push(await request.json())
        return HttpResponse.json({ ok: true })
      }),
    )
    renderApp('/set-password?token=abc')
    await user.type(await screen.findByLabelText('Password'), 'a long passphrase')
    await user.type(screen.getByLabelText('Type it again'), 'a long passphrase')
    await user.click(screen.getByRole('button', { name: 'Save password' }))
    expect(await screen.findByRole('heading', { name: 'Password saved' })).toBeInTheDocument()
    expect(saved).toEqual([{ token: 'abc', password: 'a long passphrase' }])
  })
})

describe('api client CSRF', () => {
  it('sends the token on writes and fetches a fresh one once if the server refuses it', async () => {
    let issued = 0
    const sent = []
    server.use(
      http.get('*/api/auth/csrf', () => HttpResponse.json({ token: `t${++issued}` })),
      http.post('*/api/notes-test', ({ request }) => {
        const token = request.headers.get('x-csrf-token')
        sent.push(token)
        return token === 't2'
          ? HttpResponse.json({ ok: true })
          : HttpResponse.json({ error: { code: 'csrf_failed', message: 'Refresh.' } }, { status: 403 })
      }),
    )
    await expect(api('/notes-test', { method: 'POST', body: {} })).resolves.toEqual({ ok: true })
    expect(sent).toEqual(['t1', 't2'])
  })

  it('sends no token on sign-in steps or GET requests', async () => {
    const headers = []
    server.use(
      http.post('*/api/auth/reset', ({ request }) => {
        headers.push(request.headers.get('x-csrf-token'))
        return new HttpResponse(null, { status: 202 })
      }),
    )
    await api('/auth/reset', { method: 'POST', body: { email: 'a@harbour.test' } })
    expect(headers).toEqual([null])
  })
})
