import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { QueryClientProvider } from '@tanstack/react-query'
import { setupServer } from 'msw/node'
import { http, HttpResponse } from 'msw'
import { queryClient } from '../lib/queryClient.js'
import Signup from './Signup.jsx'

// Paying right after asking for a plan (/signup). The server's side: apps/server/tests/test_payments.py.

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  vi.unstubAllGlobals()
})
afterAll(() => server.close())

function show(path) {
  queryClient.clear()
  const router = createMemoryRouter([{ path: '/signup', element: <Signup /> }], { initialEntries: [path] })
  render(<QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>)
}

async function send(answer) {
  server.use(http.post('*/api/plan-requests', () => HttpResponse.json(answer, { status: 201 })))
  const user = userEvent.setup()
  show('/signup?plan=ai_receptionist')
  await user.type(screen.getByLabelText(/Your name/), 'Ada Visitor')
  await user.type(screen.getByLabelText(/Work email/), 'ada@shop.test')
  await user.type(screen.getByLabelText(/Business name/), 'Ada’s Shop')
  await user.click(screen.getByRole('checkbox', { name: /may contact me/ }))
  await user.click(screen.getByRole('button', { name: 'Send plan request' }))
  return user
}

describe('paying for a plan', () => {
  it('asks for the card after the form and opens Stripe’s page', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, href: window.location.href, assign })
    const user = await send({ reference: 'PR-000007', pay: '7b0c1f0e-3a55-4b06-9f0e-0a8f5f3b1c11', test: true })
    expect(await screen.findByRole('heading', { level: 1, name: 'Last step: payment' }, { timeout: 10_000 })).toBeInTheDocument()
    expect(screen.getByText(/C\$79 a month and C\$149 setup, once, before tax/)).toBeInTheDocument()
    expect(screen.getByText(/No real money is taken/)).toHaveTextContent('Test mode.')
    server.use(http.post('*/api/plan-requests/:id/checkout', () => HttpResponse.json({ error: { code: 'x', message: 'Try later.' } }, { status: 503 })))
    await user.click(screen.getByRole('button', { name: 'Pay by card' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Try later.')
    server.use(http.post('*/api/plan-requests/7b0c1f0e-3a55-4b06-9f0e-0a8f5f3b1c11/checkout', () => HttpResponse.json({ url: 'https://stripe.test/pay' })))
    await user.click(screen.getByRole('button', { name: 'Pay by card' }))
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://stripe.test/pay'))
  }, 30_000)

  it('says thank you after paying, and only takes the request where card payments are off', async () => {
    show('/signup?paid=PR-000007&email=1&test=1')
    expect(screen.getByRole('heading', { level: 1, name: /your payment went through/ })).toBeInTheDocument()
    expect(screen.getByText('PR-000007')).toBeInTheDocument()
    expect(screen.getByText(/within 24 business hours\. A confirmation/)).toBeInTheDocument()
    expect(screen.getByText(/No money was taken/)).toBeInTheDocument()
  })

  it('without card payments the request is all there is', async () => {
    await send({ reference: 'PR-000008' })
    expect(await screen.findByRole('heading', { level: 1, name: 'Request received' }, { timeout: 10_000 })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Pay by card' })).toBeNull()
  }, 30_000)
})
