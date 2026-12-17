import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach } from 'vitest'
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

// Usage and admin screens against the mock API (the real API has its own tests).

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

/** Replace Harbour A's voice usage this cycle with one event of `minutes` (allowance is 100). */
function setVoiceMinutes(minutes) {
  store.db.usageEvents = store.db.usageEvents.filter((e) => !(e.businessId === IDS.businesses.harbourA && e.kind === 'voice_minutes'))
  store.db.usageEvents.push({ id: 'test-event', businessId: IDS.businesses.harbourA, channelKind: 'voice', kind: 'voice_minutes', quantity: minutes, occurredAt: new Date().toISOString() })
}

describe('/app/usage', () => {
  beforeEach(() => signInAs('a@harbour.test'))

  it.each([
    [79, null],
    [80, '80% used'],
    [100, 'Limit reached'],
  ])('at %i of 100 minutes the meter shows %s', async (minutes, note) => {
    setVoiceMinutes(minutes)
    renderApp('/app/usage')
    const meter = await screen.findByRole('meter', { name: 'Voice minutes, Harbour Business A' })
    expect(meter).toHaveAttribute('aria-valuenow', String(minutes))
    if (note) expect(meter).toHaveAttribute('aria-valuetext', expect.stringContaining(note))
    else expect(meter.getAttribute('aria-valuetext')).not.toMatch(/80% used|Limit reached/)
    expect(screen.getByText('Not included in this package.')).toBeInTheDocument() // chats are not in Harbour's package
  })

  it('switches cycle in the URL, and the export link follows the filters', async () => {
    const user = userEvent.setup()
    const router = renderApp('/app/usage')
    await screen.findByRole('meter', { name: /Voice minutes/ })
    expect(screen.getByRole('link', { name: 'Export CSV' })).toHaveAttribute('href', '/api/usage?format=csv')
    await user.selectOptions(screen.getByLabelText('Billing cycle'), 'previous')
    await waitFor(() => expect(router.state.location.search).toBe('?cycle=previous'))
    expect(screen.getByRole('link', { name: 'Export CSV' })).toHaveAttribute('href', '/api/usage?cycle=previous&format=csv')
    expect(screen.queryByLabelText('Business')).toBeNull() // one business: no filter
  })
})

describe('/admin/tenants', () => {
  beforeEach(() => signInAs('admin@pulse.test'))

  it('lists tenants and creates one, then opens it', { timeout: 20_000 }, async () => {
    const user = userEvent.setup()
    const router = renderApp('/admin/tenants')
    const table = await screen.findByRole('table', { name: 'Tenants' })
    expect(within(table).getByRole('link', { name: 'Harbour Group' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Create tenant' }))
    const dialog = await screen.findByRole('dialog', { name: 'Create tenant' })
    await user.click(within(dialog).getByRole('button', { name: 'Create tenant' }))
    expect(await within(dialog).findByText('Enter the account name.')).toBeInTheDocument()

    await user.type(within(dialog).getByLabelText(/Account name/), 'Lakeside Dental')
    await user.selectOptions(within(dialog).getByLabelText('Package'), 'AI Receptionist')
    expect(within(dialog).getByLabelText('Monthly rate (C$)')).toHaveValue(79)
    expect(within(dialog).getByLabelText('Voice minutes per cycle')).toHaveValue(200)
    await user.type(within(dialog).getByLabelText('Business 1 name'), 'Lakeside Main St')
    await user.click(within(dialog).getByRole('button', { name: 'Create tenant' }))

    expect(await screen.findByText('Lakeside Dental created')).toBeInTheDocument()
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/admin\/tenants\/[0-9a-f-]+$/))
    expect(await screen.findByRole('heading', { level: 1, name: 'Lakeside Dental' }, { timeout: 10_000 })).toBeInTheDocument()
  })
})

describe('/admin/tenants/:id', () => {
  beforeEach(() => signInAs('admin@pulse.test'))
  const path = `/admin/tenants/${IDS.tenants.harbour}`

  it('has six tabs that work with the arrow keys and keep the tab in the URL', async () => {
    const user = userEvent.setup()
    const router = renderApp(path)
    const tabs = await screen.findAllByRole('tab', {}, { timeout: 10_000 })
    expect(tabs.map((t) => t.textContent)).toEqual(['Profile', 'Routing', 'Channels', 'Dashboard access', 'Usage', 'Account'])
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true')
    tabs[0].focus()
    await user.keyboard('{ArrowRight}')
    await waitFor(() => expect(router.state.location.search).toBe('?tab=routing'))
    expect(screen.getByRole('tab', { name: 'Routing' })).toHaveFocus()
    expect(screen.getByRole('tabpanel', { name: 'Routing' })).toBeInTheDocument()
    await user.keyboard('{End}')
    await waitFor(() => expect(router.state.location.search).toBe('?tab=account'))
  })

  it('asks before turning a channel off, changes only that channel, and can be cancelled', async () => {
    const user = userEvent.setup()
    renderApp(`${path}?tab=channels`)
    const voiceA = await screen.findByRole('group', { name: 'Voice for Harbour Business A' }, { timeout: 10_000 })
    const before = store.db.channels.filter((c) => c.businessId === IDS.businesses.harbourA).map((c) => [c.kind, c.state])

    await user.click(within(voiceA).getByRole('button', { name: 'Off' }))
    let confirm = await screen.findByRole('dialog', { name: 'Turn voice off for Harbour Business A?' })
    expect(confirm).toHaveTextContent('Only this channel changes.')
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(store.db.channels.find((c) => c.businessId === IDS.businesses.harbourA && c.kind === 'voice').state).not.toBe('off')

    await user.click(within(voiceA).getByRole('button', { name: 'Off' }))
    confirm = await screen.findByRole('dialog', { name: 'Turn voice off for Harbour Business A?' })
    await user.click(within(confirm).getByRole('button', { name: 'Turn off' }))
    expect(await screen.findByText('Voice is now off')).toBeInTheDocument()
    const after = store.db.channels.filter((c) => c.businessId === IDS.businesses.harbourA).map((c) => [c.kind, c.state])
    expect(after).toEqual(before.map(([kind, state]) => [kind, kind === 'voice' ? 'off' : state]))
    await waitFor(() => expect(within(voiceA).getByRole('button', { name: 'Off' })).toHaveAttribute('aria-pressed', 'true'))
  })

  it('asks before changing routing', async () => {
    const user = userEvent.setup()
    renderApp(`${path}?tab=routing`)
    const inbox = (await screen.findAllByLabelText('Callback inbox', {}, { timeout: 10_000 }))[0]
    await user.clear(inbox)
    await user.type(inbox, 'front@harbour.test')
    await user.click(screen.getAllByRole('button', { name: 'Save routing' })[0])
    const confirm = await screen.findByRole('dialog', { name: 'Change routing for Harbour Business A?' })
    await user.click(within(confirm).getByRole('button', { name: 'Change routing' }))
    expect(await screen.findByText('Routing saved')).toBeInTheDocument()
    expect(store.db.businesses.find((b) => b.id === IDS.businesses.harbourA).callbackInbox).toBe('front@harbour.test')
  })

  it('asks before suspending, with an optional reason', async () => {
    const user = userEvent.setup()
    renderApp(`${path}?tab=account`)
    await user.click(await screen.findByRole('button', { name: 'Suspend account' }, { timeout: 10_000 }))
    const confirm = await screen.findByRole('dialog', { name: 'Suspend this account?' })
    await user.type(within(confirm).getByLabelText(/Reason/), 'Unpaid invoice')
    await user.click(within(confirm).getByRole('button', { name: 'Suspend account' }))
    expect(await screen.findByText('Account is now suspended')).toBeInTheDocument()
    expect(store.db.tenants.find((t) => t.id === IDS.tenants.harbour).status).toBe('suspended')
    expect(await screen.findByRole('button', { name: 'Activate account' })).toBeInTheDocument()
  })
})

describe('/admin/activity', () => {
  beforeEach(() => signInAs('admin@pulse.test'))

  it('filters by level and opens a row to show its details', async () => {
    const user = userEvent.setup()
    const router = renderApp('/admin/activity')
    await screen.findAllByRole('button', { expanded: false }, { timeout: 10_000 })
    await user.selectOptions(screen.getByLabelText('Level'), 'warning')
    await waitFor(() => expect(router.state.location.search).toBe('?level=warning'))
    const row = await screen.findByRole('button', { name: /voice minutes used/ })
    await user.click(row)
    expect(row).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Who')).toBeInTheDocument()
  })
})

describe('WhatsApp numbers (plan Section 12, step 8)', () => {
  beforeEach(() => signInAs('admin@pulse.test'))

  it('adds a business’s WhatsApp number on the Channels tab, shows it not linked, then lists it on /admin/whatsapp', { timeout: 20_000 }, async () => {
    const user = userEvent.setup()
    const router = renderApp(`/admin/tenants/${IDS.tenants.harbour}?tab=channels`)
    await user.click(await screen.findByRole('button', { name: 'Add WhatsApp number for Harbour Business A' }, { timeout: 10_000 }))
    const dialog = await screen.findByRole('dialog', { name: 'Add a WhatsApp number for Harbour Business A' })
    await user.type(within(dialog).getByLabelText('WhatsApp number'), '555')
    await user.click(within(dialog).getByRole('button', { name: 'Add number' }))
    expect(await within(dialog).findAllByText('Enter the WhatsApp number with its country code, like +1 902 555 0100.')).not.toHaveLength(0)

    await user.clear(within(dialog).getByLabelText('WhatsApp number'))
    await user.type(within(dialog).getByLabelText('WhatsApp number'), '+1 902 555 0101')
    await user.click(within(dialog).getByRole('button', { name: 'Add number' }))
    expect(await screen.findByText('WhatsApp number added for Harbour Business A')).toBeInTheDocument()
    const row = await screen.findByRole('group', { name: 'WhatsApp for Harbour Business A' })
    expect(row.closest('li')).toHaveTextContent('+19025550101')
    expect(row.closest('li')).toHaveTextContent('Not linked yet')
    expect(screen.queryByRole('button', { name: 'Add WhatsApp number for Harbour Business A' })).toBeNull()
    expect(store.db.channels.find((c) => c.kind === 'whatsapp')).toMatchObject({ phoneNumber: '19025550101', monthlyLimit: 300 })

    await router.navigate('/admin/whatsapp')
    const table = await screen.findByRole('table', { name: 'WhatsApp numbers' }, { timeout: 10_000 })
    expect(within(table).getByRole('link', { name: 'Harbour Business A' })).toHaveAttribute('href', `/admin/tenants/${IDS.tenants.harbour}`)
    expect(table).toHaveTextContent('+19025550101')
    expect(table).toHaveTextContent('Not linked yet')
  })

  it('says how to add a number when there are none', async () => {
    renderApp('/admin/whatsapp')
    expect(await screen.findByText('No WhatsApp numbers yet', {}, { timeout: 10_000 })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', '/admin/whatsapp')
  })
})
