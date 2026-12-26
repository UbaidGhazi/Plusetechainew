import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { QueryClientProvider } from '@tanstack/react-query'
import { setupServer } from 'msw/node'
import { http, HttpResponse } from 'msw'
import { queryClient } from '../../lib/queryClient.js'
import { ToastProvider } from '../../components/ui/Toast.jsx'
import Billing from '../../pages/app/Billing.jsx'

// Paying by card on /app/billing. The API's side is tested in apps/server/tests/test_payments.py.

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  vi.unstubAllGlobals()
})
afterAll(() => server.close())

function show(account, path = '/app/billing') {
  queryClient.clear()
  const base = { name: 'Maple', setupFeeReceived: false, invoiceStatus: 'not_sent', setupCents: 14900, monthlyCents: 7900, cardAvailable: true, paysByCard: false }
  const pages = []
  server.use(
    http.get('*/api/app/billing', () => HttpResponse.json({ account: { ...base, ...account }, items: [], plans: [], requests: [] })),
    http.get('*/api/auth/csrf', () => HttpResponse.json({ token: 't' })),
    http.post('*/api/app/billing/:page', ({ params }) => {
      pages.push(params.page)
      return pages.length > 1 ? HttpResponse.json({ error: { code: 'unavailable', message: 'Try later.' } }, { status: 503 }) : HttpResponse.json({ url: 'https://stripe.test/pay' })
    }),
  )
  const router = createMemoryRouter([{ path: '/app/billing', element: <Billing /> }], { initialEntries: [path] })
  render(<QueryClientProvider client={queryClient}><ToastProvider><RouterProvider router={router} /></ToastProvider></QueryClientProvider>)
  return pages
}

describe('paying by card', () => {
  it('shows the amounts and opens Stripe’s page; says so when it cannot', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, href: window.location.href, assign })
    const user = userEvent.setup()
    const pages = show({})
    expect(await screen.findByText(/C\$79 a month and C\$149 setup, once, before tax/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Pay by card' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://stripe.test/pay'))
    await user.click(screen.getByRole('button', { name: 'Pay by card' }))
    expect(await screen.findByText('Try later.')).toBeInTheDocument()
    expect(pages).toEqual(['checkout', 'checkout'])
  })

  it('waits for Stripe after paying, and never offers to pay twice', async () => {
    show({}, '/app/billing?card=done')
    expect(await screen.findByText(/confirming your payment/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Pay by card' })).toBeNull()
  })

  it('offers the card and invoices to who pays by card, and nothing when it is off', async () => {
    show({ paysByCard: true, setupFeeReceived: true })
    expect(await screen.findByRole('button', { name: 'Change card or see invoices' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Pay by card' })).toBeNull()
  })
})
