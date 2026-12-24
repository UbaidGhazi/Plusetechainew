import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { QueryClientProvider } from '@tanstack/react-query'
import { setupServer } from 'msw/node'
import { routes } from '../router.jsx'
import { queryClient } from '../lib/queryClient.js'
import { ME_KEY } from '../lib/auth.jsx'
import { resetCsrfToken } from '../lib/apiClient.js'
import { firstPageFor, setDashPrefs } from '../lib/dashPrefs.js'
import { ToastProvider } from '../components/ui/Toast.jsx'
import { createStore } from '../mocks/store.js'
import { createHandlers } from '../mocks/handlers.js'

// /profile against the mock API; the real endpoint has its own tests.

const server = setupServer()
let store
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  setDashPrefs({ theme: 'light', menu: 'names', firstPage: '/admin' })
})
afterAll(() => server.close())

async function openAs(email) {
  store = createStore()
  server.use(...createHandlers(store, { defaultEmail: email }))
  queryClient.clear()
  queryClient.setQueryData(ME_KEY, store.me(store.userByEmail(email)))
  resetCsrfToken()
  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/profile'] })} />
      </ToastProvider>
    </QueryClientProvider>,
  )
  await screen.findByRole('heading', { level: 1, name: 'My profile' }, { timeout: 10_000 })
  return screen.findByRole('textbox', { name: 'Full name' })
}

describe('/profile', () => {
  it('saves a new name, shown at once in the top bar; email and role stay read-only', async () => {
    const user = userEvent.setup()
    const name = await openAs('a@harbour.test')
    expect(screen.getByRole('textbox', { name: 'Work email' })).toBeDisabled()
    expect(screen.getByRole('textbox', { name: 'Role' })).toHaveValue('Business staff')
    await user.clear(name)
    await user.type(name, 'Hana Leigh')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByRole('button', { name: /^Hana Leigh\s*, account menu$/ })).toBeInTheDocument()
    expect(store.userByEmail('a@harbour.test').name).toBe('Hana Leigh')
  })

  it('asks for a name when it is empty', async () => {
    const user = userEvent.setup()
    await user.clear(await openAs('a@harbour.test'))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Enter your name.')).toBeInTheDocument()
  })

  it('turns lead emails off for business staff', async () => {
    const user = userEvent.setup()
    await openAs('a@harbour.test')
    await user.click(screen.getByRole('switch', { name: 'Lead emails' }))
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Lead emails' })).not.toBeChecked())
    expect(store.userByEmail('a@harbour.test').notifyEmail).toBe(false)
  })

  it('lets an admin choose the first page; nobody else is sent there', async () => {
    const user = userEvent.setup()
    await openAs('admin@pulse.test')
    expect(screen.queryByRole('switch', { name: 'Lead emails' })).toBeNull()
    await user.selectOptions(screen.getByRole('combobox', { name: 'First page' }), 'Leads')
    expect(firstPageFor({ user: { role: 'admin' } }, '/admin')).toBe('/admin/leads')
    expect(firstPageFor({ user: { role: 'owner' } }, '/app')).toBe('/app')
    setDashPrefs({ firstPage: 'https://example.com' })
    expect(firstPageFor({ user: { role: 'admin' } }, '/admin')).toBe('/admin')
  })
})
