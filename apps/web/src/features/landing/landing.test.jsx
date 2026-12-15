import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { setupServer } from 'msw/node'
import { http, HttpResponse, delay } from 'msw'
import { PLANS, formatCad } from '@pulse/shared'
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
    expect(screen.getByRole('link', { name: 'Explore plans' })).toHaveAttribute('href', '/pricing')
    expect(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Pricing' })).toHaveAttribute('href', '/pricing')
    expect(within(screen.getByRole('navigation', { name: 'Footer' })).getByRole('link', { name: 'Pricing' })).toHaveAttribute('href', '/pricing')
  })

  it('leads with the short headline; the sample call is no longer in the hero (15 Dec 2026)', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Never miss a customer again.')
    expect(screen.queryByRole('link', { name: 'Hear our AI Receptionist (sample call)' })).toBeNull()
    expect(screen.queryByText(/Experience AI Voice Technology/i)).toBeNull()
  })

  it('follows the page order from the website review', () => {
    renderPage()
    const sections = [...document.querySelectorAll('main section[id]')].map((el) => el.id)
    const order = ['how', 'agents', 'demos', 'businesses', 'industries', 'plans', 'trust', 'faq']
    expect(sections.filter((id) => order.includes(id))).toEqual(order)
    expect(sections.indexOf('how')).toBe(0)
    // The final call to action comes last, after the FAQ.
    const faq = document.getElementById('faq')
    expect(faq.compareDocumentPosition(screen.getByRole('button', { name: /demo request form/i })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('links each working demo, lists the industries and compares the plans', () => {
    renderPage()
    const demos = screen.getByRole('region', { name: 'Try the assistants yourself.' })
    expect(within(demos).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([
      '/solutions/ai-receptionist/demo',
      '/solutions/website-lead-desk/demo',
      '/solutions/whatsapp-lead-desk/demo',
    ])
    const industries = screen.getByRole('region', { name: 'Built for service businesses.' })
    expect(within(industries).getAllByRole('listitem')).toHaveLength(10)
    expect(within(industries).getByText(/does not give medical, legal or financial advice/)).toBeInTheDocument()
    const plans = screen.getByRole('region', { name: 'Compare the plans.' })
    PLANS.forEach((p) => {
      const row = within(plans).getByRole('link', { name: p.name }).closest('li')
      expect(row).toHaveTextContent(formatCad(p.monthlyCents))
      expect(row).toHaveTextContent(p.comingSoon ? 'Coming soon' : 'Available now')
    })
    expect(within(plans).getByRole('link', { name: 'Compare every plan' })).toHaveAttribute('href', '/pricing#compare')
  })

  it('explains why Deskavo with five points, after the plan comparison', () => {
    renderPage()
    const why = screen.getByRole('region', { name: 'The front desk with Full Context' })
    expect(within(why).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Your data stays yours.',
      'Only answers you approved.',
      'Your team stays in control.',
      'Every channel, one inbox.',
      'No surprise bills.',
    ])
    const sections = [...document.querySelectorAll('main section[id]')].map((el) => el.id)
    expect(sections.indexOf('why')).toBe(sections.indexOf('plans') + 1)
  })

  it('shows the growth graph after the dashboard and the promise quote after the FAQ', () => {
    renderPage()
    const promise = screen.getByRole('region', { name: 'Our promise' })
    expect(within(promise).getByText(/Calls, chats and messages captured and organized/)).toBeInTheDocument()
    expect(within(promise).getByText('Deskavo')).toBeInTheDocument()
    const growth = screen.getByRole('region', { name: /Grow without missing a lead\./ })
    expect(within(growth).getAllByRole('definition').map((d) => d.textContent)).toEqual(['8', '1 inbox', '80%', '1 dashboard'])
    const follows = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(follows(document.getElementById('businesses'), growth)).toBe(true)
    expect(follows(growth, document.getElementById('industries'))).toBe(true)
    expect(document.getElementById('faq').compareDocumentPosition(promise) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('leaves the offers and usage limits off the landing page; the footer links Usage limits to pricing', () => {
    renderPage()
    expect(screen.queryByRole('region', { name: 'Three ways to start.' })).toBeNull()
    expect(document.getElementById('limits')).toBeNull()
    expect(within(screen.getByRole('navigation', { name: 'Footer' })).getByRole('link', { name: 'Usage limits' })).toHaveAttribute('href', '/pricing#limits')
  })

  it('lists the products in the navbar menu, next to Pricing and Demos', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', { name: 'Products' }))
    const menu = await screen.findByRole('menu')
    expect(within(menu).getAllByRole('menuitem').map((a) => a.getAttribute('href'))).toEqual([
      '/solutions/ai-receptionist',
      '/solutions/website-lead-desk',
      '/solutions/whatsapp-lead-desk',
      '/subscriptions#agents',
      '/solutions',
    ])
    const main = screen.getByRole('navigation', { name: 'Main' })
    expect(within(main).getByRole('link', { name: 'Demos' })).toHaveAttribute('href', '/subscriptions#demos')
    expect(within(main).queryByRole('link', { name: 'Usage limits' })).toBeNull()
  })

  it('never shows the private C$50 offer, checkout or card fields', () => {
    renderPage()
    const text = document.body.textContent
    expect(text).not.toMatch(/C\$50(?![0-9])/)
    expect(text).not.toMatch(/founding/i)
    expect(text).not.toMatch(/checkout|credit card|card number|overage/i)
    expect(document.querySelector('input[autocomplete^="cc-"]')).toBeNull()
  })

  it('marks each assistant available now or coming soon, with a plan link and the right next step', () => {
    renderPage()
    PLANS.forEach((plan) => {
      const panel = within(document.getElementById(`agent-${plan.code}`))
      expect(panel.getByText(plan.comingSoon ? 'Coming soon' : 'Available now')).toBeInTheDocument()
      expect(panel.getByRole('link', { name: `View plan: ${plan.name}` })).toHaveAttribute('href', `/pricing#plan-${plan.code}`)
      if (plan.comingSoon) {
        expect(panel.getByRole('link', { name: `Request a demo of ${plan.name}` })).toHaveAttribute('href', `/subscriptions?package=${plan.code}#demo`)
        expect(panel.queryByRole('link', { name: /Choose this plan/ })).toBeNull()
      } else {
        expect(panel.getByRole('link', { name: `Choose this plan: ${plan.name}` })).toHaveAttribute('href', `/signup?plan=${plan.code}`)
      }
    })
  })

  it('labels every picture of made-up businesses, people and figures as sample data', () => {
    renderPage()
    // The hero picture (one note for phones, one for desktop; CSS shows one) and the multi-business
    // dashboard each carry the note...
    expect(screen.getAllByText('Sample data: the businesses, people and figures shown are illustrative.')).toHaveLength(3)
    expect(within(screen.getByRole('region', { name: /Multiple businesses\. One powerful dashboard\./ })).getByText(/^Sample data:/)).toBeInTheDocument()
    // ...and each of the eight assistant scenes has its own badge.
    PLANS.forEach((plan) => expect(within(document.getElementById(`agent-${plan.code}`)).getByText('Sample data')).toBeInTheDocument())
  })

  it('explains privacy, support and billing, with an anchor for each and no promises not yet decided', () => {
    renderPage()
    const trust = screen.getByRole('region', { name: 'Clear about your data, your plan and your support.' })
    for (const [id, title] of [['your-data', 'Privacy and your data'], ['support', 'Support'], ['billing', 'Plans and billing']]) {
      expect(within(trust).getByRole('article', { name: title })).toHaveAttribute('id', id)
    }
    expect(within(trust).getByText(/We do not store call recordings, call transcripts, chat message text or WhatsApp messages\./)).toBeInTheDocument()
    expect(within(trust).getByText(/Cancellation terms are confirmed with you before your plan starts\./)).toBeInTheDocument()
    // Nothing about hosting location or retention periods until they are decided.
    expect(trust.textContent).not.toMatch(/retain|retention|hosted in|data cent(er|re)/i)
  })

  it('answers common questions, with the plans available now taken from the plans config', async () => {
    const user = userEvent.setup()
    renderPage()
    const faq = screen.getByRole('region', { name: 'Questions, answered.' })
    const question = within(faq).getByText('Which plans can I start today?')
    await user.click(question)
    const live = PLANS.filter((p) => !p.comingSoon).map((p) => p.name)
    live.forEach((name) => expect(question.closest('details')).toHaveTextContent(name))
    expect(question.closest('details')).toHaveAttribute('open')
  })

  it('links the footer to privacy, support, billing and the FAQ', () => {
    renderPage()
    const footer = screen.getByRole('contentinfo')
    expect(within(footer).getByRole('link', { name: 'Privacy and data' })).toHaveAttribute('href', '/subscriptions#your-data')
    expect(within(footer).getByRole('link', { name: 'Support' })).toHaveAttribute('href', '/subscriptions#support')
    expect(within(footer).getByRole('link', { name: 'Billing and cancellation' })).toHaveAttribute('href', '/subscriptions#billing')
    expect(within(footer).getByRole('link', { name: 'FAQ' })).toHaveAttribute('href', '/subscriptions#faq')
  })

  it('walks one request through the agents in five cards, and staff confirm the booking', async () => {
    const user = userEvent.setup()
    renderPage()
    const how = screen.getByRole('region', { name: /Agents that work as one team\./ })
    expect(how).toHaveAttribute('id', 'how')
    const steps = within(how).getAllByRole('heading', { level: 3 })
    expect(steps.map((s) => s.textContent)).toEqual(['A request comes in', 'AI answers and records it', 'Routed to your team', 'Your staff confirm', 'Scheduled and followed up'])
    // Every step's words are there, with the agents it uses.
    expect(within(how).getByText('Your staff check availability and confirm the visit.')).toBeInTheDocument()
    expect(within(how).getAllByRole('list', { name: 'Agents in this step' })[0]).toHaveTextContent('AI Receptionist')
    // The numbers on the line pick a step; scrolling moves the cards, nothing plays by itself.
    expect(within(how).getByRole('button', { name: 'Step 1: A request comes in' })).toHaveAttribute('aria-current', 'step')
    const approve = within(how).getByRole('button', { name: 'Step 4: Your staff confirm' })
    await user.click(approve)
    expect(approve).toHaveAttribute('aria-current', 'step')
    expect(within(how).getByRole('button', { name: 'Step 1: A request comes in' })).not.toHaveAttribute('aria-current')
    expect(within(how).queryByRole('button', { name: 'Pause the walkthrough' })).toBeNull()
  })

  it('opens and closes the mobile menu by keyboard', async () => {
    const user = userEvent.setup()
    renderPage()
    const button = screen.getByRole('button', { name: 'Open menu' })
    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(document.getElementById('mobile-menu')).toBeInTheDocument()
    expect(within(document.getElementById('mobile-menu')).getByRole('link', { name: 'AI Receptionist' })).toHaveAttribute('href', '/solutions/ai-receptionist')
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
