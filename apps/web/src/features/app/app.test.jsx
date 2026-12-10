import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { QueryClientProvider } from '@tanstack/react-query'
import { setupServer } from 'msw/node'
import { IDS } from '@pulse/db/seed-data'
import { routes } from '../../router.jsx'
import { queryClient } from '../../lib/queryClient.js'
import { ME_KEY } from '../../lib/auth.jsx'
import { resetCsrfToken } from '../../lib/apiClient.js'
import { ToastProvider } from '../../components/ui/Toast.jsx'
import { createStore } from '../../mocks/store.js'
import { createHandlers } from '../../mocks/handlers.js'

// Business dashboard screens (/app) against the mock API. The real API has its own tests in
// apps/api/test/business.test.js; these check what each person sees and can do on screen.

const server = setupServer()
let store
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function signInAs(email) {
  store = createStore()
  server.use(...createHandlers(store, { defaultEmail: email }))
  queryClient.clear()
  queryClient.setQueryData(ME_KEY, store.me(store.userByEmail(email)))
  resetCsrfToken()
}

function renderApp(path) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>,
  )
  return router
}

const nav = () => screen.getAllByRole('navigation', { name: 'Dashboard' })[0]

describe('plan decides the screens', () => {
  it('an AI Receptionist owner gets Calls but no Chat widget', async () => {
    signInAs('both@harbour.test')
    renderApp('/app')
    expect(await screen.findByRole('link', { name: /^New\s*\d+\s*leads$/ })).toBeInTheDocument()
    expect(within(nav()).getByRole('link', { name: 'Calls' })).toBeInTheDocument()
    expect(within(nav()).queryByRole('link', { name: 'Chat widget' })).toBeNull()
    expect(within(nav()).getByRole('link', { name: 'Team' })).toBeInTheDocument()
  })

  it('a Website Lead Desk owner gets Chat widget, and /app/calls is not found', async () => {
    signInAs('staff@maplegrove.test')
    renderApp('/app/calls')
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
    expect(within(nav()).queryByRole('link', { name: 'Calls' })).toBeNull()
    expect(within(nav()).getByRole('link', { name: 'Chat widget' })).toBeInTheDocument()
  })

  it.each(['/app/billing', '/app/team', '/app/businesses', '/app/chat-widget'])('business staff get not found at %s', async (path) => {
    signInAs('a@harbour.test')
    renderApp(path)
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
  })

  it('a plan change shows on the next load', async () => {
    signInAs('staff@maplegrove.test')
    store.db.subscriptions.find((s) => s.businessId === IDS.businesses.maple).planCode = 'ai_receptionist'
    queryClient.setQueryData(ME_KEY, store.me(store.userByEmail('staff@maplegrove.test')))
    renderApp('/app')
    await screen.findByRole('link', { name: /^New\s*\d+\s*leads$/ })
    expect(within(nav()).getByRole('link', { name: 'Calls' })).toBeInTheDocument()
    expect(within(nav()).queryByRole('link', { name: 'Chat widget' })).toBeNull()
  })
})

describe('/app screens', () => {
  it('Overview counts only this person’s leads', async () => {
    signInAs('a@harbour.test')
    renderApp('/app')
    const mine = store.db.leads.filter((l) => l.businessId === IDS.businesses.harbourA && l.status === 'new').length
    expect(await screen.findByRole('link', { name: new RegExp(`^New\\s*${mine}\\s*leads$`) })).toHaveAttribute('href', '/app/leads?status=new')
    expect(screen.getByRole('heading', { name: 'Harbour Business A' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Harbour Business B' })).toBeNull()
  })

  it('Calls lists answered calls with minutes, and a voicemail with no details', async () => {
    signInAs('both@harbour.test')
    renderApp('/app/calls')
    const table = await screen.findByRole('table', { name: 'Calls' })
    expect(within(table).getByText('Caller left no details')).toBeInTheDocument()
    expect(within(table).getAllByRole('link', { name: /^PL-/ }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('meter', { name: /Voice minutes/ })).toHaveLength(2)
  })

  it('Chat widget shows the greeting, FAQs and the fallback form', async () => {
    signInAs('staff@maplegrove.test')
    renderApp('/app/chat-widget')
    expect(await screen.findByRole('heading', { name: 'Maple Grove Realty' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Approved FAQs \(\d+\)/ })).toBeInTheDocument()
    expect(screen.getByRole('meter', { name: /Chat sessions this cycle/ })).toBeInTheDocument()
  })

  it('Agents shows each agent with its state in words, and the Coming soon plans', async () => {
    signInAs('both@harbour.test')
    renderApp('/app/agents')
    expect(await screen.findByRole('heading', { name: 'Harbour Business A' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Coming soon' })).toBeInTheDocument()
  })

  it('Business detail shows the pending routing request, and a second one is refused', async () => {
    const user = userEvent.setup()
    signInAs('both@harbour.test')
    renderApp(`/app/businesses/${IDS.businesses.harbourB}`)
    expect(await screen.findByRole('heading', { name: 'Harbour Business B', level: 1 })).toBeInTheDocument()
    expect(screen.getByText('Routing change')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Request a change' }))
    const dialog = await screen.findByRole('dialog', { name: 'Change callback inbox or fallback' })
    await user.clear(within(dialog).getByLabelText('Callback inbox'))
    await user.type(within(dialog).getByLabelText('Callback inbox'), 'new@harbour.test')
    await user.type(within(dialog).getByLabelText('Fallback destination'), 'Front desk')
    await user.click(within(dialog).getByRole('button', { name: 'Send request' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('already waiting for Deskavo')
  })

  it('Business detail of another tenant is not found', async () => {
    signInAs('both@harbour.test')
    renderApp(`/app/businesses/${IDS.businesses.maple}`)
    expect(await screen.findByRole('heading', { name: 'Business not found' })).toBeInTheDocument()
  })

  it('Billing sends a plan change request, and it shows as waiting', async () => {
    const user = userEvent.setup()
    signInAs('staff@maplegrove.test')
    renderApp('/app/billing')
    expect(await screen.findByText('Sent')).toBeInTheDocument() // the latest invoice
    await user.click(screen.getByRole('button', { name: 'Request a plan change' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Send request' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(await screen.findByText('Plan change')).toBeInTheDocument()
    expect(store.db.changeRequests.filter((r) => r.kind === 'plan_change')).toHaveLength(1)
  })

  it('Team invites a staff member and removes one', async () => {
    const user = userEvent.setup()
    signInAs('both@harbour.test')
    renderApp('/app/team')
    const table = await screen.findByRole('table', { name: 'Team' })
    expect(within(table).getByRole('cell', { name: 'Priya Shah' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Invite staff' }))
    const dialog = await screen.findByRole('dialog', { name: 'Invite a staff member' })
    await user.type(within(dialog).getByLabelText('Name'), 'Nia Park')
    await user.type(within(dialog).getByLabelText('Work email'), 'nia@harbour.test')
    await user.click(within(dialog).getByLabelText('Harbour Business A'))
    await user.click(within(dialog).getByRole('button', { name: 'Send invite' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(await within(table).findByRole('cell', { name: 'Nia Park' })).toBeInTheDocument()

    await user.click(within(table).getByRole('button', { name: 'Remove Priya Shah' }))
    await user.click(await screen.findByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(within(screen.getByRole('table', { name: 'Team' })).queryByRole('cell', { name: 'Priya Shah' })).toBeNull())
    expect(store.userByEmail('b@harbour.test').status).toBe('removed')
  })

  it('Settings turns lead emails off', async () => {
    const user = userEvent.setup()
    signInAs('a@harbour.test')
    renderApp('/app/settings')
    const box = await screen.findByRole('checkbox', { name: /Email me when a lead/ })
    expect(box).toBeChecked()
    await user.click(box)
    await waitFor(() => expect(box).not.toBeChecked())
    expect(store.userByEmail('a@harbour.test').notifyEmail).toBe(false)
  })
})
