import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { setupServer } from 'msw/node'
import { http, HttpResponse, delay } from 'msw'
import Subscriptions from '../../pages/Subscriptions.jsx'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

/** Records every inquiry body the API receives and answers with `respond(body, n)`. */
function inquiryApi(respond) {
  const bodies = []
  server.use(
    http.post('*/api/inquiries', async ({ request }) => {
      const body = await request.json()
      bodies.push(body)
      return respond(body, bodies.length)
    }),
  )
  return bodies
}

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Subscriptions />
    </QueryClientProvider>,
  )
}

/** The form lives in a dialog that the round arrow in the dark call to action opens. */
async function openForm(user) {
  await user.click(screen.getByRole('button', { name: 'Open the demo request form' }))
  return screen.findByRole('dialog', { name: 'Request a demo' })
}

async function fillValidForm(user) {
  await user.type(await screen.findByLabelText(/^Name/), 'Ada Fern')
  await user.type(screen.getByLabelText('Email'), 'ada@example.test')
  await user.type(screen.getByLabelText(/What do you need/), 'Please call me about the receptionist.')
  await user.click(screen.getByLabelText(/may contact me/))
}

describe('landing content', () => {
  it('sends visitors to the pricing page instead of listing packages', () => {
    renderPage()
    expect(screen.queryByRole('region', { name: 'Packages' })).toBeNull()
    expect(screen.getByRole('link', { name: 'See pricing' })).toHaveAttribute('href', '/pricing')
    expect(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Pricing' })).toHaveAttribute('href', '/pricing')
    expect(within(screen.getByRole('navigation', { name: 'Footer' })).getByRole('link', { name: 'Pricing' })).toHaveAttribute('href', '/pricing')
  })

  it('never shows the private C$50 offer, checkout or card fields', () => {
    renderPage()
    const text = document.body.textContent
    expect(text).not.toMatch(/C\$50(?![0-9])/)
    expect(text).not.toMatch(/founding/i)
    expect(text).not.toMatch(/checkout|credit card|card number|overage/i)
    expect(document.querySelector('input[autocomplete^="cc-"]')).toBeNull()
  })

  it('compares usage limits and says what happens at the limit', () => {
    renderPage()
    const table = screen.getByRole('table', { name: /what happens at the limit/i })
    expect(within(table).getAllByRole('row')).toHaveLength(9)
    expect(within(table).getByText('Calls go to voicemail and your callback inbox.')).toBeInTheDocument()
  })

  it('has the three how-it-works steps in order', () => {
    renderPage()
    const steps = within(screen.getByRole('region', { name: 'How it works' })).getAllByRole('heading', { level: 3 })
    expect(steps.map((s) => s.textContent)).toEqual(['Setup', 'AI assists', 'Your staff confirm'])
  })

  it('opens and closes the mobile menu by keyboard', async () => {
    const user = userEvent.setup()
    renderPage()
    const button = screen.getByRole('button', { name: 'Open menu' })
    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(document.getElementById('mobile-menu')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(document.getElementById('mobile-menu')).toBeNull()
    expect(screen.getByRole('button', { name: 'Open menu' })).toHaveFocus()
  })
})

describe('inquiry form', () => {
  it('keeps the form closed until the arrow is pressed, and closes it again', async () => {
    const user = userEvent.setup()
    renderPage()
    expect(screen.queryByRole('dialog')).toBeNull()
    const dialog = await openForm(user)
    expect(await within(dialog).findByLabelText(/^Name/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Close the form' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: 'Open the demo request form' })).toHaveFocus()
  })

  it('shows the spec 9 messages and sends nothing when invalid', async () => {
    const bodies = inquiryApi(() => HttpResponse.json({}, { status: 500 }))
    const user = userEvent.setup()
    renderPage()
    await openForm(user)
    await user.click(await screen.findByRole('button', { name: 'Send request' }))
    expect(await screen.findByText('Enter your name.')).toBeInTheDocument()
    expect(screen.getByText('Enter an email or phone number.')).toBeInTheDocument()
    expect(screen.getByText('Tell us what you need.')).toBeInTheDocument()
    expect(screen.getByText('Tick the box so we can contact you.')).toBeInTheDocument()
    expect(screen.getByLabelText(/^Name/)).toHaveFocus()
    expect(bodies).toHaveLength(0)
  })

  it('disables the button while sending, then shows the reference', async () => {
    const bodies = inquiryApi(async () => {
      await delay(50)
      return HttpResponse.json({ leadId: crypto.randomUUID(), reference: 'PL-001200' }, { status: 201 })
    })
    const user = userEvent.setup()
    renderPage()
    await openForm(user)
    await fillValidForm(user)
    await user.click(screen.getByRole('button', { name: 'Send request' }))
    expect(screen.getByRole('button', { name: /Sending/ })).toBeDisabled()

    expect(await screen.findByTestId('inquiry-reference')).toHaveTextContent('PL-001200')
    expect(screen.getByRole('heading', { name: /we have your request/ })).toHaveFocus()
    expect(bodies[0]).toMatchObject({ name: 'Ada Fern', email: 'ada@example.test', consent: true, website: '' })
    expect(bodies[0].idempotencyKey).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('shows the same success message for a duplicate', async () => {
    inquiryApi(() => HttpResponse.json({ leadId: crypto.randomUUID(), reference: 'PL-001100' }, { status: 200 }))
    const user = userEvent.setup()
    renderPage()
    await openForm(user)
    await fillValidForm(user)
    await user.click(screen.getByRole('button', { name: 'Send request' }))
    expect(await screen.findByRole('heading', { name: /we have your request/ })).toBeInTheDocument()
    expect(screen.getByTestId('inquiry-reference')).toHaveTextContent('PL-001100')
  })

  it('keeps input on failure and retries with the same idempotency key', async () => {
    const bodies = inquiryApi((body, n) =>
      n === 1 ? HttpResponse.error() : HttpResponse.json({ leadId: crypto.randomUUID(), reference: 'PL-001300' }, { status: 201 }),
    )
    const user = userEvent.setup()
    renderPage()
    await openForm(user)
    await fillValidForm(user)
    await user.click(screen.getByRole('button', { name: 'Send request' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not send your request/)
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Ada Fern')
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByTestId('inquiry-reference')).toHaveTextContent('PL-001300')
    expect(bodies).toHaveLength(2)
    expect(bodies[1].idempotencyKey).toBe(bodies[0].idempotencyKey)
  })

  it('uses a new idempotency key for the next request', async () => {
    const bodies = inquiryApi((body, n) => HttpResponse.json({ leadId: crypto.randomUUID(), reference: `PL-00140${n}` }, { status: 201 }))
    const user = userEvent.setup()
    renderPage()
    await openForm(user)
    await fillValidForm(user)
    await user.click(screen.getByRole('button', { name: 'Send request' }))
    await user.click(await screen.findByRole('button', { name: 'Send another request' }))
    expect(screen.getByLabelText(/^Name/)).toHaveValue('')
    await fillValidForm(user)
    await user.click(screen.getByRole('button', { name: 'Send request' }))
    await screen.findByText('PL-001402')
    expect(bodies[1].idempotencyKey).not.toBe(bodies[0].idempotencyKey)
  })

  it('shows the server message when rate limited', async () => {
    inquiryApi(() =>
      HttpResponse.json({ error: { code: 'slow_down', message: 'Too many attempts. Please wait a few minutes and try again.' } }, { status: 429 }),
    )
    const user = userEvent.setup()
    renderPage()
    await openForm(user)
    await fillValidForm(user)
    await user.click(screen.getByRole('button', { name: 'Send request' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts')
  })

  it('shows server field errors next to the fields', async () => {
    inquiryApi(() =>
      HttpResponse.json({ error: { code: 'invalid', message: 'Check the highlighted fields.', fieldErrors: { phone: ['Enter a valid phone number.'] } } }, { status: 422 }),
    )
    const user = userEvent.setup()
    renderPage()
    await openForm(user)
    await fillValidForm(user)
    await user.click(screen.getByRole('button', { name: 'Send request' }))
    expect(await screen.findByText('Enter a valid phone number.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText('Phone')).toHaveFocus())
  })

  it('opens the form from a #demo link, preselects the package from /pricing and focuses Name', async () => {
    window.history.pushState({}, '', '/subscriptions?package=ai_receptionist#demo')
    try {
      renderPage()
      expect(await screen.findByRole('dialog', { name: 'Request a demo' })).toBeInTheDocument()
      await waitFor(() => expect(screen.getByLabelText(/^Name/)).toHaveFocus())
      expect(screen.getByLabelText('Package (optional)')).toHaveValue('ai_receptionist')
    } finally {
      window.history.pushState({}, '', '/')
    }
  })

  it('ignores a package code that is not a plan', async () => {
    window.history.pushState({}, '', '/subscriptions?package=founding_offer')
    try {
      renderPage()
      await openForm(userEvent.setup())
      expect(await screen.findByLabelText('Package (optional)')).toHaveValue('')
    } finally {
      window.history.pushState({}, '', '/')
    }
  })
})
