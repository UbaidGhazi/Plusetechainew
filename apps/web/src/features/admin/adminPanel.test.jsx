import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { QueryClientProvider } from '@tanstack/react-query'
import { setupServer } from 'msw/node'
import { IDS } from '@pulse/db/seed-data'
import { PLANS } from '@pulse/shared'
import { routes } from '../../router.jsx'
import { queryClient } from '../../lib/queryClient.js'
import { ME_KEY } from '../../lib/auth.jsx'
import { resetCsrfToken } from '../../lib/apiClient.js'
import { setDashPrefs } from '../../lib/dashPrefs.js'
import { ToastProvider } from '../../components/ui/Toast.jsx'
import { createStore } from '../../mocks/store.js'
import { createHandlers } from '../../mocks/handlers.js'

// Admin panel screens from step 4 (Overview, Dashboard access, Approvals, Plans, Usage, Users)
// and the two-step sign-in setup, against the mock API. The real API has its own tests.

const server = setupServer()
let store
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function signInAs(email) {
  store = createStore()
  server.use(...createHandlers(store, { defaultEmail: email }))
  queryClient.clear()
  queryClient.setQueryData(ME_KEY, email ? store.me(store.userByEmail(email)) : null)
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

const h1 = (name) => screen.findByRole('heading', { level: 1, name }, { timeout: 10_000 })
const liveCodes = PLANS.filter((p) => !p.comingSoon).map((p) => p.code)

describe('/admin overview', () => {
  beforeEach(() => signInAs('admin@pulse.test'))

  it('shows the month’s figures, what needs attention as links, and Harbour A near its minutes', async () => {
    renderApp('/admin')
    await h1('Overview')
    const summary = await screen.findByRole('list', { name: 'Summary' })
    const figures = store.adminOverview()
    expect(within(summary).getAllByRole('listitem')).toHaveLength(4)
    expect(within(summary).getByRole('link', { name: 'Leads this month' }).closest('li')).toHaveTextContent(`${figures.leads.lastMonth} last month`)
    const attention = screen.getByRole('list', { name: 'Needs attention' })
    expect(within(attention).getByRole('link', { name: '1 request to approve' })).toHaveAttribute('href', '/admin/approvals')
    expect(within(attention).getByRole('link', { name: '2 businesses at 80% or more' })).toHaveAttribute('href', '/admin/usage')
    expect(within(attention).getByRole('link', { name: /overdue leads?$/ })).toHaveAttribute('href', '/admin/leads?tab=overdue')
    expect(screen.getByRole('meter', { name: 'Voice minutes, Harbour Business A' })).toBeInTheDocument()
  })

  it('switches the circle from status to source, both adding up to this month', async () => {
    const user = userEvent.setup()
    renderApp('/admin')
    const total = store.adminOverview().leads.thisMonth
    const adds = (list) => within(list).getAllByRole('link').reduce((n, l) => n + Number(l.lastChild.textContent), 0)
    expect(adds(await screen.findByRole('list', { name: 'Leads by status' }))).toBe(total)
    await user.click(screen.getByRole('button', { name: 'Source' }))
    const bySource = screen.getByRole('list', { name: 'Leads by source' })
    expect(adds(bySource)).toBe(total)
    expect(within(bySource).getByRole('link', { name: /^Phone/ })).toHaveAttribute('href', '/admin/leads?tab=all&channel=phone')
  })

  it('shows the follow-ups due on the chosen day', async () => {
    const user = userEvent.setup()
    renderApp('/admin')
    const days = within(await screen.findByRole('group', { name: 'Day' })).getAllByRole('button')
    expect(days).toHaveLength(7)
    const { start, items } = store.adminOverview().followUps
    await user.click(days[0])
    const due = items.filter((l) => l.dueDate === start)
    const list = screen.getByRole('list', { name: /^Follow-ups due/ })
    expect(within(list).queryAllByRole('link')).toHaveLength(due.length)
  })

  it('turns dark, keeps the choice, and leaves the public site alone', async () => {
    const user = userEvent.setup()
    const router = renderApp('/admin')
    await h1('Overview')
    await user.click(screen.getByRole('button', { name: 'Dark mode' }))
    expect(document.documentElement).toHaveClass('dash-on', 'dash-dark')
    expect(JSON.parse(localStorage.getItem('deskavo:dashboard')).theme).toBe('dark')
    await router.navigate('/set-password')
    await waitFor(() => expect(document.documentElement).not.toHaveClass('dash-dark'))
    expect(document.documentElement).not.toHaveClass('dash-on')
    setDashPrefs({ theme: 'light' })
  })

  it('shrinks the menu to icons and keeps every page name', async () => {
    const user = userEvent.setup()
    renderApp('/admin')
    await h1('Overview')
    await user.click(screen.getByRole('button', { name: 'Icons only menu' }))
    expect(screen.getByRole('link', { name: 'Businesses' })).toHaveAttribute('title', 'Businesses')
    setDashPrefs({ menu: 'names' })
  })
})

describe('/admin/tenants/:id Dashboard access', () => {
  beforeEach(() => signInAs('admin@pulse.test'))
  const path = `/admin/tenants/${IDS.tenants.harbour}?tab=access`

  it('closes a screen the plan opens, and logs it', async () => {
    const user = userEvent.setup()
    renderApp(path)
    const section = await screen.findByRole('region', { name: 'Harbour Business A' }, { timeout: 10_000 })
    const usage = within(section).getByRole('checkbox', { name: /Usage/ })
    expect(usage).toBeChecked()
    await user.click(usage)
    await user.click(within(section).getByRole('button', { name: 'Save screens' }))
    expect(await screen.findByText('Screens saved')).toBeInTheDocument()
    const sub = store.db.subscriptions.find((s) => s.businessId === IDS.businesses.harbourA)
    expect(sub.closedScreens).toEqual(['usage'])
    expect(store.db.activity.at(-1).action).toBe('subscription.screens_changed')
  })

  it('moves a business to another plan after confirming', async () => {
    const user = userEvent.setup()
    renderApp(path)
    const section = await screen.findByRole('region', { name: 'Harbour Business A' }, { timeout: 10_000 })
    const current = store.db.subscriptions.find((s) => s.businessId === IDS.businesses.harbourA).planCode
    const target = PLANS.find((p) => liveCodes.includes(p.code) && p.code !== current)
    await user.selectOptions(within(section).getByLabelText('Plan'), target.code)
    await user.click(within(section).getByRole('button', { name: 'Change plan' }))
    const confirm = await screen.findByRole('dialog', { name: `Move Harbour Business A to ${target.name}?` })
    await user.click(within(confirm).getByRole('button', { name: 'Change plan' }))
    expect(await screen.findByText(`Harbour Business A is now on ${target.name}`)).toBeInTheDocument()
    expect(store.db.subscriptions.find((s) => s.businessId === IDS.businesses.harbourA).planCode).toBe(target.code)
  })

  it('says Deskavo’s own account has no business dashboard', async () => {
    renderApp(`/admin/tenants/${IDS.tenants.pulse}?tab=access`)
    expect(await screen.findByText('No business dashboard', {}, { timeout: 10_000 })).toBeInTheDocument()
  })
})

describe('/admin/approvals', () => {
  beforeEach(() => signInAs('admin@pulse.test'))

  it('approves the routing request, which changes the business and moves it to Decided', async () => {
    const user = userEvent.setup()
    const router = renderApp('/admin/approvals')
    await h1('Approvals')
    expect(await screen.findByText('b.team@harbour.test')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Approve' }))
    const dialog = await screen.findByRole('dialog', { name: /^Approve: / })
    await user.type(within(dialog).getByLabelText(/Note/), 'Agreed on the phone')
    await user.click(within(dialog).getByRole('button', { name: 'Approve and apply' }))
    expect(await screen.findByText('Request approved')).toBeInTheDocument()
    expect(await screen.findByText('Nothing waiting')).toBeInTheDocument()
    expect(store.db.businesses.find((b) => b.id === IDS.businesses.harbourB).callbackInbox).toBe('b.team@harbour.test')

    await user.click(screen.getByRole('button', { name: 'Decided' }))
    await waitFor(() => expect(router.state.location.search).toBe('?view=decided'))
    expect(await screen.findByText(/by Ava Admin on .*: Agreed on the phone/)).toBeInTheDocument()
  })

  it('rejects without changing the business', async () => {
    const user = userEvent.setup()
    renderApp('/admin/approvals')
    await screen.findByText('b.team@harbour.test', {}, { timeout: 10_000 })
    const before = store.db.businesses.find((b) => b.id === IDS.businesses.harbourB).callbackInbox
    await user.click(screen.getByRole('button', { name: 'Reject' }))
    const dialog = await screen.findByRole('dialog', { name: /^Reject: / })
    await user.click(within(dialog).getByRole('button', { name: 'Reject request' }))
    expect(await screen.findByText('Request rejected')).toBeInTheDocument()
    expect(store.db.businesses.find((b) => b.id === IDS.businesses.harbourB).callbackInbox).toBe(before)
    expect(store.db.changeRequests[0].status).toBe('rejected')
  })
})

describe('/admin/plans', () => {
  beforeEach(() => signInAs('admin@pulse.test'))

  it('publishes a new price version, keeping the old one', async () => {
    const user = userEvent.setup()
    renderApp('/admin/plans')
    await h1('Plans and pricing')
    const plan = PLANS.find((p) => !p.comingSoon)
    const before = store.db.plans.filter((p) => p.code === plan.code).length
    await user.click((await screen.findAllByRole('button', { name: 'Add a version' }))[0])
    const dialog = await screen.findByRole('dialog', { name: `New version of ${plan.name}` })
    const monthly = within(dialog).getByLabelText('Monthly rate (CAD)')
    await user.clear(monthly)
    await user.type(monthly, '123.45')
    await user.click(within(dialog).getByRole('button', { name: 'Publish version' }))
    expect(await screen.findByText(`${plan.name}: new version published`)).toBeInTheDocument()
    const versions = store.db.plans.filter((p) => p.code === plan.code)
    expect(versions).toHaveLength(before + 1)
    expect(versions.at(-1).monthlyCents).toBe(12345)
  })
})

describe('/admin/usage', () => {
  beforeEach(() => signInAs('admin@pulse.test'))

  it('filters by customer and links each business to its caps', async () => {
    const user = userEvent.setup()
    const router = renderApp('/admin/usage')
    await screen.findByRole('meter', { name: 'Voice minutes, Harbour Business A' }, { timeout: 10_000 })
    expect(screen.getByRole('link', { name: 'Change caps for Harbour Business A' })).toHaveAttribute('href', `/admin/tenants/${IDS.tenants.harbour}?tab=channels`)
    await user.selectOptions(screen.getByLabelText('Customer account'), IDS.tenants.maple)
    await waitFor(() => expect(router.state.location.search).toBe(`?tenantId=${IDS.tenants.maple}`))
    await waitFor(() => expect(screen.queryByRole('meter', { name: 'Voice minutes, Harbour Business A' })).toBeNull())
    expect(screen.getByRole('link', { name: 'Export CSV' }).getAttribute('href')).toContain(`tenantId=${IDS.tenants.maple}`)
  })
})

describe('/admin/users', () => {
  beforeEach(() => signInAs('admin@pulse.test'))

  it('creates an owner for an account, and refuses a taken email', async () => {
    const user = userEvent.setup()
    renderApp('/admin/users')
    await screen.findByRole('table', { name: 'Users' }, { timeout: 10_000 })
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    const dialog = await screen.findByRole('dialog', { name: 'Create an account' })
    await user.type(within(dialog).getByLabelText('Name'), 'Nia Brook')
    await user.type(within(dialog).getByLabelText('Work email'), 'a@harbour.test')
    await user.selectOptions(within(dialog).getByLabelText('Role'), 'owner')
    await user.selectOptions(within(dialog).getByLabelText('Account they own'), IDS.tenants.maple)
    await user.click(within(dialog).getByRole('button', { name: 'Create account' }))
    await waitFor(() => expect(within(dialog).getByLabelText('Work email')).toHaveAccessibleDescription('Someone already uses this email. Use a different one.'))

    await user.clear(within(dialog).getByLabelText('Work email'))
    await user.type(within(dialog).getByLabelText('Work email'), 'nia@maplegrove.test')
    await user.click(within(dialog).getByRole('button', { name: 'Create account' }))
    expect(await screen.findByText('Account created')).toBeInTheDocument()
    const created = store.userByEmail('nia@maplegrove.test')
    expect(created).toMatchObject({ role: 'owner', tenantId: IDS.tenants.maple, mfaEnabled: false })
  })

  it('resets two-step sign-in for Omar, and offers no actions on your own row', async () => {
    const user = userEvent.setup()
    renderApp('/admin/users')
    const table = await screen.findByRole('table', { name: 'Users' }, { timeout: 10_000 })
    const own = within(table).getByRole('row', { name: /Ava Admin/ })
    expect(within(own).getByText('You')).toBeInTheDocument()
    expect(within(own).queryByRole('button')).toBeNull()

    await user.click(within(table).getByRole('button', { name: 'Reset two-step sign-in for Omar Diaz' }))
    const confirm = await screen.findByRole('dialog', { name: 'Reset two-step sign-in for Omar Diaz?' })
    await user.click(within(confirm).getByRole('button', { name: 'Reset' }))
    expect(await screen.findByText('Two-step sign-in reset for Omar Diaz')).toBeInTheDocument()
    expect(store.userByEmail('both@harbour.test').mfaEnabled).toBe(false)
    expect(store.db.activity.at(-1)).toMatchObject({ action: 'user.mfa_reset', level: 'warning' })
  })

  it('changes lead staff to admin through Edit', async () => {
    const user = userEvent.setup()
    renderApp('/admin/users')
    const table = await screen.findByRole('table', { name: 'Users' }, { timeout: 10_000 })
    await user.click(within(table).getByRole('button', { name: 'Edit Sam Sales' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit Sam Sales' })
    expect(within(dialog).getAllByRole('option').map((o) => o.textContent)).toContain('Admin')
    await user.selectOptions(within(dialog).getByLabelText('Role'), 'admin')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Sam Sales updated')).toBeInTheDocument()
    expect(store.userByEmail('sales@pulse.test').role).toBe('admin')
  })
})

describe('two-step sign-in setup', () => {
  it('asks lead staff without it to set it up at sign-in, then signs them in', async () => {
    signInAs(null)
    store.userByEmail('sales@pulse.test').mfaEnabled = false
    const user = userEvent.setup()
    const router = renderApp('/login?as=lead')
    await user.type(await screen.findByLabelText('Email'), 'sales@pulse.test')
    await user.type(screen.getByLabelText('Password'), 'demo')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await h1('Set up two-step sign-in')).toBeInTheDocument()
    expect(screen.getByText('JBSW Y3DP EHPK 3PXP')).toBeInTheDocument()
    await user.type(screen.getByLabelText('6-digit code'), '123456')
    await user.click(screen.getByRole('button', { name: 'Turn on and sign in' }))
    expect(await h1('Leads')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/leads')
    expect(store.userByEmail('sales@pulse.test').mfaEnabled).toBe(true)
  })

  it('lets an owner turn it on in Settings', async () => {
    signInAs('staff@maplegrove.test')
    const user = userEvent.setup()
    renderApp('/app/settings')
    await user.click(await screen.findByRole('button', { name: 'Turn on two-step sign-in' }, { timeout: 10_000 }))
    await user.type(await screen.findByLabelText('6-digit code'), '123456')
    await user.click(screen.getByRole('button', { name: 'Turn on' }))
    expect(await screen.findByText('Two-step sign-in is on')).toBeInTheDocument()
    expect(store.userByEmail('staff@maplegrove.test').mfaEnabled).toBe(true)
  })
})
