import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { QueryClientProvider } from '@tanstack/react-query'
import { setupServer } from 'msw/node'
import { PLANS } from '@pulse/shared'
import { routes } from '../../router.jsx'
import { queryClient } from '../../lib/queryClient.js'
import { ME_KEY } from '../../lib/auth.jsx'
import { resetCsrfToken } from '../../lib/apiClient.js'
import { ToastProvider } from '../../components/ui/Toast.jsx'
import { createStore } from '../../mocks/store.js'
import { createHandlers } from '../../mocks/handlers.js'

// Step 6: a visitor's plan request (/signup), the admin's decision (Approvals), the new owner's
// setup (/app/setup) and the activation, against the mock API. The real API has its own tests.

const server = setupServer()
let store
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function signInAs(email, existing) {
  store = existing ?? createStore()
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
const VISITOR = {
  planCode: 'website_lead_desk', name: 'Nora North', email: 'nora@northbakery.test', phone: undefined,
  businessName: 'North Bakery', timeZone: 'America/Halifax', consent: true, website: '',
}
const admin = () => store.userByEmail('admin@pulse.test')

/** A pending request, then (optionally) the admin's approval: an onboarding account with its owner. */
function seedRequest(s, { approve = false } = {}) {
  s.createPlanRequest({ ...VISITOR, idempotencyKey: crypto.randomUUID() })
  const r = s.db.planRequests.at(-1)
  if (approve) {
    s.decidePlanRequest(s.userByEmail('admin@pulse.test'), r.id, {
      decision: 'approve', planCode: r.planCode, businessName: r.businessName, timeZone: r.timeZone, ownerName: r.name, ownerEmail: r.email, billingDay: 9,
    })
  }
  return r
}

describe('/signup (plan request)', () => {
  it('preselects the plan from /pricing, sends the request and creates no account', async () => {
    signInAs(null)
    const user = userEvent.setup()
    const users = store.db.users.length
    renderApp('/signup?plan=website_lead_desk')
    await h1('Choose a plan')
    const plan = screen.getByLabelText(/^Plan/)
    expect(plan).toHaveValue('website_lead_desk')
    // Coming soon plans cannot be chosen.
    const offered = within(plan).getAllByRole('option').map((o) => o.value).filter(Boolean)
    expect(offered).toEqual(PLANS.filter((p) => !p.comingSoon).map((p) => p.code))

    await user.click(screen.getByRole('button', { name: 'Send plan request' }))
    expect(await screen.findByText('Enter your work email.')).toBeInTheDocument()
    expect(screen.getByText('Tick the box so we can contact you.')).toBeInTheDocument()

    await user.type(screen.getByLabelText(/^Your name/), VISITOR.name)
    await user.type(screen.getByLabelText(/^Work email/), VISITOR.email)
    await user.type(screen.getByLabelText(/^Business name/), VISITOR.businessName)
    await user.click(screen.getByRole('checkbox', { name: /Deskavo may contact me/ }))
    await user.click(screen.getByRole('button', { name: 'Send plan request' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Request received' }, { timeout: 10_000 })).toHaveFocus()
    expect(screen.getByTestId('plan-request-reference')).toHaveTextContent('PR-000001')
    expect(screen.getByText(/No account has been created yet/)).toBeInTheDocument()
    expect(store.db.planRequests).toHaveLength(1)
    expect(store.db.planRequests[0]).toMatchObject({ status: 'pending', planCode: 'website_lead_desk', email: VISITOR.email })
    expect(store.db.users).toHaveLength(users)
  })
})

describe('/admin/approvals plan requests', () => {
  it('approves a request with the visitor’s answers: an onboarding account, channels off, the owner invited', async () => {
    signInAs('admin@pulse.test')
    const r = seedRequest(store)
    const user = userEvent.setup()
    renderApp('/admin/approvals')
    const section = await screen.findByRole('region', { name: 'Plan requests from the website' }, { timeout: 10_000 })
    expect(within(section).getByText('Website Lead Desk for North Bakery')).toBeInTheDocument()
    expect(within(section).getByText(VISITOR.email)).toBeInTheDocument()

    await user.click(within(section).getByRole('button', { name: 'Approve' }))
    const dialog = await screen.findByRole('dialog', { name: `Approve plan request ${r.ref}` })
    expect(within(dialog).getByLabelText(/^Business name/)).toHaveValue('North Bakery')
    expect(within(dialog).getByLabelText(/^Owner email/)).toHaveValue(VISITOR.email)
    expect(within(dialog).getByLabelText(/^Time zone/)).toHaveValue('America/Halifax')
    await user.click(within(dialog).getByRole('button', { name: 'Create the account' }))

    expect(await screen.findByText('Account created')).toBeInTheDocument()
    const tenant = store.db.tenants.find((t) => t.name === 'North Bakery')
    expect(tenant).toMatchObject({ status: 'onboarding', planCode: 'website_lead_desk' })
    const b = store.db.businesses.find((x) => x.tenantId === tenant.id)
    expect(store.db.channels.filter((c) => c.businessId === b.id).map((c) => c.state)).toEqual(['off', 'off'])
    expect(store.userByEmail(VISITOR.email)).toMatchObject({ role: 'owner', tenantId: tenant.id })
    expect(store.db.planRequests[0]).toMatchObject({ status: 'approved', tenantId: tenant.id })
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Plan requests from the website' })).not.toBeInTheDocument())
  })

  it('refuses an owner email someone already uses, and keeps the dialog open', async () => {
    signInAs('admin@pulse.test')
    seedRequest(store)
    const user = userEvent.setup()
    renderApp('/admin/approvals')
    const section = await screen.findByRole('region', { name: 'Plan requests from the website' }, { timeout: 10_000 })
    await user.click(within(section).getByRole('button', { name: 'Approve' }))
    const dialog = await screen.findByRole('dialog')
    const email = within(dialog).getByLabelText(/^Owner email/)
    await user.clear(email)
    await user.type(email, 'both@harbour.test')
    await user.click(within(dialog).getByRole('button', { name: 'Create the account' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Someone already uses this email')
    expect(store.db.tenants.some((t) => t.name === 'North Bakery')).toBe(false)
  })

  it('rejects a request and creates nothing', async () => {
    signInAs('admin@pulse.test')
    seedRequest(store)
    const tenants = store.db.tenants.length
    const user = userEvent.setup()
    renderApp('/admin/approvals')
    const section = await screen.findByRole('region', { name: 'Plan requests from the website' }, { timeout: 10_000 })
    await user.click(within(section).getByRole('button', { name: 'Reject' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText(/^Note/), 'Outside our service area')
    await user.click(within(dialog).getByRole('button', { name: 'Reject request' }))
    expect(await screen.findByText('Plan request rejected')).toBeInTheDocument()
    expect(store.db.planRequests[0]).toMatchObject({ status: 'rejected', decisionNote: 'Outside our service area' })
    expect(store.db.tenants).toHaveLength(tenants)
  })
})

describe('/app/setup (new account)', () => {
  it('sends the new owner to setup, then submits it for activation', async () => {
    const s = createStore()
    seedRequest(s, { approve: true })
    signInAs(VISITOR.email, s)
    const user = userEvent.setup()
    const router = renderApp('/app')
    await h1('Set up your account')
    expect(router.state.location.pathname).toBe('/app/setup')
    const nav = screen.getAllByRole('navigation', { name: 'Dashboard' })[0]
    expect(within(nav).getAllByRole('link').map((a) => a.textContent.trim())).toContain('Set up')

    await user.click(await screen.findByRole('button', { name: 'Submit for activation' }, { timeout: 10_000 }))
    expect(await screen.findByText('Enter the inbox email address.')).toBeInTheDocument()
    expect(screen.getByText('Enter the question.')).toBeInTheDocument()

    await user.type(screen.getByLabelText(/^Callback inbox/), 'callbacks@northbakery.test')
    await user.type(screen.getByLabelText(/^Fallback destination/), '+1 902 555 0100')
    await user.type(screen.getByLabelText(/^Question/), 'Are you open on Sundays?')
    await user.type(screen.getByLabelText(/^Answer/), 'No, we are closed on Sundays.')
    await user.click(screen.getByRole('button', { name: 'Submit for activation' }))

    expect(await screen.findByText('Setup sent to Deskavo')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Sent for activation' })).toBeInTheDocument()
    const request = s.db.changeRequests.find((r) => r.kind === 'activation')
    expect(request).toMatchObject({ status: 'pending' })
    expect(request.details.businesses[0].faqs).toEqual([{ question: 'Are you open on Sundays?', answer: 'No, we are closed on Sundays.' }])
  })

  it('opens the dashboard once Deskavo approves the activation', async () => {
    const s = createStore()
    seedRequest(s, { approve: true })
    const owner = s.userByEmail(VISITOR.email)
    const b = s.db.businesses.find((x) => x.tenantId === owner.tenantId)
    const hours = { mon: { open: '09:00', close: '17:00' }, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null }
    s.submitActivation(owner, { businesses: [{ businessId: b.id, timeZone: b.timeZone, hours, callbackInbox: 'c@northbakery.test', fallbackDestination: '+1 902 555 0100', faqs: [{ question: 'Q?', answer: 'A.' }] }] })
    const request = s.db.changeRequests.find((r) => r.kind === 'activation')
    expect(s.decideRequest(s.userByEmail('admin@pulse.test'), request.id, { decision: 'approve' }).request.status).toBe('approved')
    expect(s.db.tenants.find((t) => t.id === owner.tenantId).status).toBe('active')
    expect(s.db.channels.filter((c) => c.businessId === b.id).every((c) => c.state === 'on')).toBe(true)
    expect(s.liveFaqs(b.id).live).toMatchObject({ version: 1, approverName: 'Ava Admin' })

    signInAs(VISITOR.email, s)
    const router = renderApp('/app/setup')
    await h1('Overview')
    expect(router.state.location.pathname).toBe('/app')
  })

  it('refuses switching an onboarding account on by hand', () => {
    const s = createStore()
    seedRequest(s, { approve: true })
    const tenantId = s.userByEmail(VISITOR.email).tenantId
    store = s
    expect(s.changeTenantStatus(admin(), tenantId, { action: 'activate' })).toMatchObject({ error: 'conflict' })
    expect(s.changeTenantStatus(admin(), tenantId, { action: 'cancel' }).tenant.status).toBe('cancelled')
  })
})
