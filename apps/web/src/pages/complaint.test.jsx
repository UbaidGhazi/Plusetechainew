import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { setupServer } from 'msw/node'
import { http, HttpResponse } from 'msw'
import Complaint from './Complaint.jsx'
import { BrandIcon } from '../components/BrandIcon.jsx'

const bodies = []
const server = setupServer(
  http.post('*/api/inquiries', async ({ request }) => {
    bodies.push(await request.json())
    return HttpResponse.json({ leadId: crypto.randomUUID(), reference: 'PL-000123' }, { status: 201 })
  }),
)
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterAll(() => server.close())

describe('/complaint', () => {
  it('asks for a topic, then sends the complaint and shows its reference', async () => {
    const user = userEvent.setup()
    render(<QueryClientProvider client={new QueryClient()}><Complaint /></QueryClientProvider>)
    expect(screen.getByRole('heading', { level: 1, name: 'Tell us what went wrong.' })).toBeInTheDocument()
    expect(screen.queryByLabelText(/Package/)).toBeNull()

    await user.type(screen.getByLabelText(/^Name/), 'Ada Fern')
    await user.type(screen.getByLabelText('Email'), 'ada@example.test')
    await user.type(screen.getByLabelText(/What happened/), 'I was charged twice.')
    await user.click(screen.getByLabelText(/may contact me/))
    await user.click(screen.getByRole('button', { name: 'Send complaint' }))
    expect(await screen.findByText('Choose what it is about.')).toBeInTheDocument()
    expect(bodies).toHaveLength(0)

    await user.selectOptions(screen.getByLabelText(/What is it about/), 'Billing')
    await user.click(screen.getByRole('button', { name: 'Send complaint' }))
    expect(await screen.findByTestId('inquiry-reference')).toHaveTextContent('PL-000123')
    expect(bodies[0]).toMatchObject({ name: 'Ada Fern', complaintTopic: 'Billing', request: 'I was charged twice.' })
  })
})

it('draws brand logos as pictures, so a hidden copy cannot take their colour away', () => {
  const { container } = render(<BrandIcon name="whatsapp" label />)
  expect(screen.getByRole('img', { name: 'WhatsApp' }).src).toMatch(/^data:image\/svg\+xml,%3Csvg%20xmlns.*linearGradient/)
  expect(container.querySelector('svg')).toBeNull()
})
