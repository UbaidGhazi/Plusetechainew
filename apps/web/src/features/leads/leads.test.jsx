import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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

// Lead tracker screens against the mock API (same rules as the real API, whose own tests cover
// the server side). Signed in as Hana Lee, staff of Harbour Business A.

const server = setupServer()
let store
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
beforeEach(() => {
  store = createStore()
  server.use(...createHandlers(store, { defaultEmail: 'a@harbour.test' }))
  queryClient.clear()
  queryClient.setQueryData(ME_KEY, store.me(store.userByEmail('a@harbour.test')))
  resetCsrfToken()
  sessionStorage.clear()
})
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function signInAs(email) {
  server.use(...createHandlers(store, { defaultEmail: email }))
  queryClient.setQueryData(ME_KEY, store.me(store.userByEmail(email)))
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

const table = () => screen.findByRole('table', { name: 'Leads' })
const bodyRows = async () => within(await table()).getAllByRole('row').slice(1)

describe('/app/leads', () => {
  it('shows the counts and 25 leads, overdue first and labelled', async () => {
    renderApp('/app/leads?tab=all')
    const rows = await bodyRows()
    expect(rows).toHaveLength(25)
    const { counts } = store.listLeads(store.userByEmail('a@harbour.test'), { tab: 'all', page: 1, pageSize: 25 })
    expect(counts.overdue).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: `Overdue${counts.overdue}` })).toBeInTheDocument()
    const overdueFlags = rows.map((r) => within(r).queryByText('Overdue') !== null)
    expect(overdueFlags[0]).toBe(true)
    expect(overdueFlags.slice(overdueFlags.indexOf(false))).not.toContain(true)
  })

  it('shows the leads as a board, one column a status, and moves one by its menu and by dragging', { timeout: 20_000 }, async () => {
    const user = userEvent.setup()
    const router = renderApp('/app/leads')
    await table()
    await user.click(screen.getByRole('button', { name: 'Board' }))
    expect(router.state.location.search).toBe('?view=board')
    const cards = (name) => screen.getByRole('list', { name: `${name} leads` })
    const names = (name) => within(cards(name)).queryAllByRole('link').map((l) => l.textContent)
    await waitFor(() => expect(names('New').length).toBeGreaterThan(1))
    const [first, second] = names('New')

    await user.selectOptions(within(within(cards('New')).getByRole('link', { name: first }).closest('li')).getByRole('combobox'), 'Assigned')
    await waitFor(() => expect(names('Assigned')).toContain(first))
    expect(names('New')).not.toContain(first)

    const dataTransfer = { setData() {} }
    const card = within(cards('New')).getByRole('link', { name: second }).closest('li')
    const target = screen.getByRole('region', { name: 'In progress' })
    fireEvent.dragStart(card, { dataTransfer })
    fireEvent.dragOver(target, { dataTransfer })
    fireEvent.drop(target, { dataTransfer })
    await waitFor(() => expect(store.listLeads(store.userByEmail('a@harbour.test'), { tab: 'all', status: 'in_progress', page: 1, pageSize: 100 }).items.map((l) => l.contact.name)).toContain(second))
    await waitFor(() => expect(names('In progress')).toContain(second))
    expect(names('New')).not.toContain(second)
  })

  it('switches to the Overdue tab and keeps the view in the URL', async () => {
    const user = userEvent.setup()
    const router = renderApp('/app/leads')
    await table()
    await user.click(screen.getByRole('button', { name: /^Overdue/ }))
    await waitFor(() => expect(router.state.location.search).toBe('?tab=overdue'))
    await waitFor(async () => {
      const rows = await bodyRows()
      expect(rows.every((r) => within(r).queryByText('Overdue'))).toBe(true)
    })
    expect(screen.getByRole('button', { name: /^Overdue/ })).toHaveAttribute('aria-pressed', 'true')
  })

  it('searches and filters, and explains when nothing matches', async () => {
    const user = userEvent.setup()
    const router = renderApp('/app/leads')
    const first = within((await bodyRows())[3]).getAllByRole('link')[0].textContent
    await user.type(screen.getByRole('searchbox', { name: /Search by reference/ }), first)
    await waitFor(async () => expect(await bodyRows()).toHaveLength(1))
    expect(router.state.location.search).toBe(`?q=${first}`)

    await user.selectOptions(screen.getByLabelText('Status'), 'closed')
    await user.clear(screen.getByRole('searchbox', { name: /Search by reference/ }))
    await user.type(screen.getByRole('searchbox', { name: /Search by reference/ }), 'zzzz-nothing')
    expect(await screen.findByText('No leads match these filters')).toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: 'Clear filters' })[0])
    await waitFor(() => expect(router.state.location.search).toBe(''))
  })
})

describe('lead detail', () => {
  async function openFirstLead(user) {
    const link = within((await bodyRows())[0]).getAllByRole('link')[0]
    const ref = link.textContent
    await user.click(link)
    const dialog = await screen.findByRole('dialog', { name: `Lead ${ref}` }, { timeout: 10_000 })
    await within(dialog).findByLabelText('Owner')
    return { dialog, ref }
  }

  it('assigns an owner, saves with a toast, and records it in the history', { timeout: 15_000 }, async () => {
    const user = userEvent.setup()
    renderApp('/app/leads')
    const { dialog } = await openFirstLead(user)
    const owner = within(dialog).getByLabelText('Owner')
    await waitFor(() => expect(within(owner).getAllByRole('option')).toHaveLength(3)) // Unassigned, Hana, Omar
    // Pick whichever person does not own the lead yet.
    const current = within(owner).getAllByRole('option').find((o) => o.selected)?.textContent
    const next = current === 'Omar Diaz' ? 'Hana Lee' : 'Omar Diaz'
    await user.selectOptions(owner, next)
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Lead saved')).toBeInTheDocument()
    // Someone else as owner gets an email alert (simulated); choosing yourself sends none.
    if (next === 'Omar Diaz') expect(screen.getByText('Omar Diaz gets an email alert.')).toBeInTheDocument()
    else expect(screen.queryByText(/gets an email alert/)).toBeNull()
    expect(await within(dialog).findByText(`Assigned to ${next}`)).toBeInTheDocument()
  })

  it('shows a conflict message when someone else saved first, and can load their version', async () => {
    const user = userEvent.setup()
    renderApp('/app/leads')
    const { dialog, ref } = await openFirstLead(user)
    const raw = store.db.leads.find((l) => l.ref === ref)
    store.patchLead(store.userByEmail('both@harbour.test'), raw.id, { version: raw.version, nextAction: 'Omar called them' })

    await user.clear(within(dialog).getByLabelText('Next action'))
    await user.type(within(dialog).getByLabelText('Next action'), 'My plan')
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent('Someone else changed this lead while you were editing.')
    expect(alert).toHaveTextContent('They changed: next action')
    expect(within(dialog).getByLabelText('Next action')).toHaveValue('My plan') // nothing lost

    await user.click(within(dialog).getByRole('button', { name: 'Use their version' }))
    expect(within(dialog).getByLabelText('Next action')).toHaveValue('Omar called them')
  })

  it('shows the due date rule from the server next to the field', async () => {
    const user = userEvent.setup()
    renderApp('/app/leads')
    const { dialog } = await openFirstLead(user)
    await user.selectOptions(within(dialog).getByLabelText('Status'), 'Follow-up due')
    await user.clear(within(dialog).getByLabelText('Due date'))
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    expect(await within(dialog).findByText(/due date/i, { selector: '#lead-due-error' })).toBeInTheDocument()
  })

  it('adds a note', async () => {
    const user = userEvent.setup()
    renderApp('/app/leads')
    const { dialog } = await openFirstLead(user)
    await user.type(within(dialog).getByLabelText('Add a note'), 'Called, left a voicemail.')
    await user.click(within(dialog).getByRole('button', { name: 'Add note' }))
    expect(await within(dialog).findByText('Called, left a voicemail.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Add a note')).toHaveValue('')
  })

  it("says not found for a lead outside the user's businesses", async () => {
    const other = store.db.leads.find((l) => l.businessId !== store.me(store.userByEmail('a@harbour.test')).businesses[0].id)
    renderApp(`/app/leads/${other.id}`)
    expect(await screen.findByText('Lead not found')).toBeInTheDocument()
    expect(screen.queryByText(other.contactName)).toBeNull()
  })

  it('closes with Escape and returns to the list with its filters', async () => {
    const user = userEvent.setup()
    const router = renderApp('/app/leads?tab=overdue')
    await openFirstLead(user)
    await user.keyboard('{Escape}')
    await waitFor(() => expect(router.state.location.pathname).toBe('/app/leads'))
    expect(router.state.location.search).toBe('?tab=overdue')
  })
})

describe('/leads (lead panel, step 5)', () => {
  beforeEach(() => signInAs('sales@pulse.test'))

  it('holds only Deskavo’s own leads, in Lead panel wording', async () => {
    renderApp('/leads')
    const rows = await bodyRows()
    // The default view is Open: every lead not booked or closed.
    const own = store.db.leads.filter((l) => l.businessId === IDS.businesses.pulse && !['booked', 'closed'].includes(l.status))
    expect(rows).toHaveLength(own.length)
    expect(screen.getByText('Lead panel')).toBeInTheDocument() // the menu title and the page eyebrow
    expect(screen.getByText(/Subscribers’ leads are not here/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Export CSV' })).toHaveAttribute('href', '/api/leads/export')
    const views = within(screen.getByRole('group', { name: 'Lead views' }))
    const tabs = ['Open', 'Overdue', 'Done', 'Mine', 'All'].map((name) => views.getByRole('button', { name: new RegExp(`^${name}`) }))
    expect(tabs).toHaveLength(5)
  })

  it('changes a status from the table, moves it to Done, and can undo', async () => {
    const user = userEvent.setup()
    renderApp('/leads')
    const rows = await bodyRows()
    const first = rows[0]
    const ref = within(first).getByRole('link').textContent
    await user.selectOptions(within(first).getByLabelText(`Status of ${ref}`), 'closed')
    expect(await screen.findByText(`${ref}: Closed`)).toBeInTheDocument()
    const links = () => screen.queryAllByRole('link', { name: ref })
    await waitFor(() => expect(links()).toHaveLength(0)) // left the Open view
    await user.click(within(screen.getByRole('group', { name: 'Lead views' })).getByRole('button', { name: /^Done/ }))
    await waitFor(() => expect(links().length).toBeGreaterThan(0))
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(links()).toHaveLength(0)) // open again, so not in Done
  })

  it('says not found for a subscriber’s lead', async () => {
    const other = store.db.leads.find((l) => l.businessId === IDS.businesses.harbourA)
    renderApp(`/leads/${other.id}`)
    expect(await screen.findByText('Lead not found', {}, { timeout: 10_000 })).toBeInTheDocument()
    expect(screen.queryByText(other.contactName)).toBeNull()
  })
})

describe('manual lead', () => {
  it('checks the form, then adds the lead and opens it', { timeout: 15_000 }, async () => {
    const user = userEvent.setup()
    renderApp('/app/leads')
    await table()
    await user.click(screen.getAllByRole('button', { name: 'New lead' })[0])
    const dialog = await screen.findByRole('dialog', { name: 'New lead' })
    await user.click(within(dialog).getByRole('button', { name: 'Add lead' }))
    expect(await within(dialog).findByText('Enter your name.')).toBeInTheDocument()

    await user.type(within(dialog).getByLabelText(/Contact name/), 'Rory Vale')
    await user.type(within(dialog).getByLabelText('Phone'), '416-555-0142')
    await user.type(within(dialog).getByLabelText(/^Request/), 'Walk-in, wants a quote.')
    await user.click(within(dialog).getByRole('button', { name: 'Add lead' }))

    expect(await screen.findByText(/^Lead PL-\d+ added$/)).toBeInTheDocument()
    // The detail page's code loads on first use, which is slow when every test file runs at once.
    const detail = await screen.findByRole('dialog', { name: /^Lead PL-/ }, { timeout: 10_000 })
    expect(within(detail).getByText('Manual')).toBeInTheDocument()
  })
})
