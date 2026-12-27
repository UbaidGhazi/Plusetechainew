import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { setupServer } from 'msw/node'
import { http, HttpResponse, delay } from 'msw'
import { PLANS } from '@pulse/shared'
import Subscriptions from '../../pages/Subscriptions.jsx'
import DemoRequest from '../../pages/DemoRequest.jsx'
import { DemosSection } from './DemosSection.jsx'
import { TrustSection } from './TrustSection.jsx'
import { HowItWorks } from './HowItWorks.jsx'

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

/** The form has its own page, /demo. */
function renderDemo() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DemoRequest />
    </QueryClientProvider>,
  )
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
    const order = ['how', 'agents', 'businesses', 'industries', 'faq']
    expect(sections.filter((id) => order.includes(id))).toEqual(order)
    expect(sections.indexOf('how')).toBe(0)
    // The demos, the plan comparison and Trust and support have their own pages now.
    for (const id of ['demos', 'plans', 'trust', 'your-data']) expect(document.getElementById(id)).toBeNull()
    // The final call to action comes last, after the FAQ.
    const faq = document.getElementById('faq')
    expect(faq.compareDocumentPosition(screen.getByRole('region', { name: /See every lead/ })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('lists the industries, with no strip of page links before the FAQ', () => {
    renderPage()
    const industries = screen.getByRole('region', { name: 'Built for service businesses.' })
    expect(within(industries).getAllByRole('listitem')).toHaveLength(10)
    expect(within(industries).getByText(/does not give medical, legal or financial advice/)).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'More about Deskavo' })).toBeNull()
  })

  it('runs the one demos page in free mode: four voices on a call, Deskavo in both chats', async () => {
    const user = userEvent.setup()
    render(<DemosSection level={1} />)
    const demos = screen.getByRole('region', { name: 'Talk to Deskavo. Right here.' })
    expect(within(demos).getByRole('heading', { level: 1 })).toBeInTheDocument()
    // The voice carousel: four voices, the arrows move to the next.
    const voices = within(demos).getByRole('group', { name: 'Voices' })
    expect(within(voices).getAllByRole('button')).toHaveLength(4)
    expect(within(voices).getByRole('button', { name: /^Call Trisha\./ })).toHaveAttribute('aria-current', 'true')
    await user.click(within(demos).getByRole('button', { name: 'Next voice' }))
    expect(within(voices).getByRole('button', { name: /^Call Rebecca\./ })).toHaveAttribute('aria-current', 'true')
    // One tap starts the call; without speech recognition here, answer buttons stand in.
    await user.click(within(demos).getByRole('button', { name: 'Start a call with Rebecca' }))
    expect(within(demos).getByRole('button', { name: 'End call' })).toBeInTheDocument()
    await user.click(within(demos).getAllByRole('button', { name: 'How much is it?' })[0]) // the call's, first on the page
    expect(within(demos).getByText(/Plans start at 39 Canadian dollars a month, before tax\./)).toHaveClass('sr-only') // no caption on screen
    // Both chats answer as Deskavo and remember the business.
    const site = within(demos).getByRole('region', { name: 'Website Lead Desk demo' })
    await user.type(within(site).getByLabelText('Message Deskavo'), 'i have a dental clinic, how can this help me{Enter}')
    expect(await within(site).findByText(/^For your dental clinic, I answer patients’ general questions/)).toBeInTheDocument()
    // It asks about the problem and how they manage today before it suggests a plan.
    await user.click(within(site).getByRole('button', { name: 'Appointment requests' }))
    await user.click(await within(site).findByRole('button', { name: 'Someone answers' }))
    await user.click(await within(site).findByRole('button', { name: 'Phone' }))
    expect(await within(site).findByText(/The AI Receptionist fits you best/)).toBeInTheDocument()
    const wa = within(demos).getByRole('region', { name: 'WhatsApp Lead Desk demo' })
    await user.type(within(wa).getByLabelText('Message Deskavo on WhatsApp'), 'do you like pizza{Enter}')
    expect(await within(wa).findByText(/Deskavo is what I know best/)).toBeInTheDocument()
    // No links to the old per-product demo pages.
    expect(within(demos).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/demo'])
  })

  it('takes a demo appointment request in the chat and shows it, without booking or saving it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 21, 10, 0)) // Monday 21 December 2026, so "monday" is the 28th
    try {
      const user = userEvent.setup()
      render(<DemosSection />)
      const wa = screen.getByRole('region', { name: 'WhatsApp Lead Desk demo' })
      await user.click(within(wa).getByRole('button', { name: 'Book an appointment' }))
      expect(await within(wa).findByText(/this is a demo, so nothing will actually be booked/)).toBeInTheDocument()
      const box = within(wa).getByLabelText('Message Deskavo on WhatsApp')
      for (const [say, next] of [
        ['teeth cleaning', /What day and time/],
        ['monday 2pm', /Monday, 28 December 2026 at 2:00 pm is open/],
        ['Sam', /S-A-M, Sam\. Is that right/],
        ['yes', /Thanks, Sam/],
        ['555 010 0123', /Your number is 555 010 0123, is that correct/],
        ['yes', /Shall I send it to the team/],
      ]) {
        await user.type(box, `${say}{Enter}`)
        expect((await within(wa).findAllByText(next)).length).toBeGreaterThan(0)
      }
      await user.type(box, 'yes{Enter}')
      const card = await within(wa).findByRole('figure', { name: 'New appointment request (demo)' })
      expect(card).toHaveTextContent('Teeth cleaning')
      expect(card).toHaveTextContent('Monday, 28 December 2026 at 2:00 pm')
      expect(card).toHaveTextContent('Not booked · not saved')
    } finally {
      vi.useRealTimers()
    }
  })

  it('explains why Deskavo with five points, after the industries', () => {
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
    expect(sections.indexOf('why')).toBe(sections.indexOf('industries') + 1)
  })

  it('shows the growth graph after the dashboard, and no promise quote', () => {
    renderPage()
    expect(screen.queryByRole('region', { name: 'Our promise' })).toBeNull()
    const growth = screen.getByRole('region', { name: /Grow without missing a lead\./ })
    expect(within(growth).getAllByRole('definition').map((d) => d.textContent)).toEqual(['4', '1 inbox', '80%', '1 dashboard'])
    const follows = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
    expect(follows(document.getElementById('businesses'), growth)).toBe(true)
    expect(follows(growth, document.getElementById('industries'))).toBe(true)
  })

  it('leaves the offers and usage limits off the landing page and the footer', () => {
    renderPage()
    expect(screen.queryByRole('region', { name: 'Three ways to start.' })).toBeNull()
    expect(document.getElementById('limits')).toBeNull()
    expect(within(screen.getByRole('navigation', { name: 'Footer' })).queryByRole('link', { name: 'Usage limits' })).toBeNull()
  })

  it('lists the products in the navbar menu, next to Pricing, Demos and Trust', async () => {
    const user = userEvent.setup()
    renderPage()
    await user.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', { name: 'Products' }))
    const menu = await screen.findByRole('menu')
    expect(within(menu).getAllByRole('menuitem').map((a) => a.getAttribute('href'))).toEqual([
      '/assistants',
      '/growthos',
    ])
    const main = screen.getByRole('navigation', { name: 'Main' })
    expect(within(main).getByRole('link', { name: 'Demos' })).toHaveAttribute('href', '/demos')
    expect(within(main).getByRole('link', { name: 'Trust' })).toHaveAttribute('href', '/trust')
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
        expect(panel.getByRole('link', { name: `Request a demo of ${plan.name}` })).toHaveAttribute('href', `/demo?package=${plan.code}`)
        expect(panel.queryByRole('link', { name: /Choose this plan/ })).toBeNull()
      } else {
        expect(panel.getByRole('link', { name: `Choose this plan: ${plan.name}` })).toHaveAttribute('href', `/signup?plan=${plan.code}`)
      }
    })
  })

  it('says once, quietly, that the hero and dashboard pictures are illustrative; the agent scenes carry no sample labels', () => {
    renderPage()
    // The hero picture carries the plain grey note (one for phones, one for desktop; CSS shows one);
    // the dashboard section no longer repeats it...
    expect(screen.getAllByText('Sample data: the businesses, people and figures shown are illustrative.')).toHaveLength(2)
    expect(within(screen.getByRole('region', { name: /Multiple businesses\. One powerful dashboard\./ })).queryByText(/^Sample data:/)).toBeNull()
    // ...and the eight assistant scenes show their platforms without any "Sample" label (concepts approved 20 Dec 2026).
    PLANS.forEach((plan) => expect(within(document.getElementById(`agent-${plan.code}`)).queryByText(/^Sample/)).toBeNull())
  })

  it('explains privacy, support and billing on the trust page, with an anchor for each and no promises not yet decided', () => {
    render(<TrustSection level={1} />)
    const trust = screen.getByRole('region', { name: 'Your customers. Your data. That’s Deskavo.' })
    // The does/never table says it plainly.
    expect(within(trust).getByRole('table', { name: 'What Deskavo does and never does' })).toBeInTheDocument()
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
    const faq = screen.getByRole('region', { name: 'Frequently asked questions' })
    const question = within(faq).getByText('Which plans can I start today?')
    const details = question.closest('details')
    expect(details).not.toHaveAttribute('open')
    await user.click(question)
    expect(details).toHaveAttribute('open')
    const live = PLANS.filter((p) => !p.comingSoon).map((p) => p.name)
    live.forEach((name) => expect(details).toHaveTextContent(name))
  })

  it('lists every question in one list, no topic buttons; each answer opens on click', () => {
    renderPage()
    const faq = screen.getByRole('region', { name: 'Frequently asked questions' })
    expect(within(faq).queryByRole('group', { name: 'Question topics' })).toBeNull()
    const all = faq.querySelectorAll('details')
    expect(all.length).toBeGreaterThan(3)
    all.forEach((d) => {
      expect(d).not.toHaveAttribute('open')
      expect(d).not.toHaveAttribute('hidden')
    })
  })

  it('links the footer to the demos, privacy, support, billing and the FAQ', () => {
    renderPage()
    const footer = screen.getByRole('contentinfo')
    // Privacy stays reachable as one small link in the copyright line; no contact line.
    expect(within(footer).queryByRole('link', { name: 'Privacy and data' })).toBeNull()
    expect(within(footer).getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/trust#your-data')
    expect(within(footer).queryByText('To contact us, use the demo request form.')).toBeNull()
    expect(within(footer).getByRole('link', { name: 'Support' })).toHaveAttribute('href', '/trust#support')
    expect(within(footer).getByRole('link', { name: 'Billing and cancellation' })).toHaveAttribute('href', '/trust#billing')
    expect(within(footer).getByRole('link', { name: 'Demos' })).toHaveAttribute('href', '/demos')
    expect(within(footer).getByRole('link', { name: 'FAQ' })).toHaveAttribute('href', '/#faq')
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
    // The numbers on the line pick a step.
    expect(within(how).getByRole('button', { name: 'Step 1: A request comes in' })).toHaveAttribute('aria-current', 'step')
    const approve = within(how).getByRole('button', { name: 'Step 4: Your staff confirm' })
    await user.click(approve)
    expect(approve).toHaveAttribute('aria-current', 'step')
    expect(within(how).getByRole('button', { name: 'Step 1: A request comes in' })).not.toHaveAttribute('aria-current')
    await user.click(within(how).getByRole('button', { name: 'Pause the walkthrough' }))
    expect(within(how).getByRole('button', { name: 'Play the walkthrough' })).toBeInTheDocument()
  })

  it('moves through the five cards by itself while on screen, and stops when paused', () => {
    vi.useFakeTimers()
    vi.stubGlobal('IntersectionObserver', class {
      constructor(tell, options) { this.tell = options?.root ? () => {} : tell }
      observe() { this.tell([{ isIntersecting: true }]) }
      unobserve() {}
      disconnect() {}
    })
    try {
      render(<HowItWorks />)
      const now = () => screen.getAllByRole('button', { name: /^Step/ }).findIndex((b) => b.getAttribute('aria-current')) + 1
      const later = () => act(() => vi.advanceTimersByTime(4600))
      const seen = [now()]
      for (let i = 0; i < 5; i++) { later(); seen.push(now()) }
      expect(seen).toEqual([1, 2, 3, 4, 5, 1])
      fireEvent.click(screen.getByRole('button', { name: 'Pause the walkthrough' }))
      later()
      expect(now()).toBe(1)
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  })

  it('opens and closes the mobile menu by keyboard', async () => {
    const user = userEvent.setup()
    renderPage()
    const button = screen.getByRole('button', { name: 'Open menu' })
    await user.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(document.getElementById('mobile-menu')).toBeInTheDocument()
    expect(within(document.getElementById('mobile-menu')).getByRole('link', { name: 'All assistants' })).toHaveAttribute('href', '/assistants')
    await user.keyboard('{Escape}')
    expect(document.getElementById('mobile-menu')).toBeNull()
    expect(screen.getByRole('button', { name: 'Open menu' })).toHaveFocus()
  })
})

describe('inquiry form', () => {
  it('has its own page with the next steps; the landing page links there instead of opening a dialog', () => {
    renderPage()
    expect(within(screen.getByRole('region', { name: /See every lead/ })).getByRole('link', { name: 'Request a demo' })).toHaveAttribute('href', '/demo')
    expect(screen.queryByLabelText(/^Name/)).toBeNull()
    cleanup()
    renderDemo()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('See Deskavo with your own calls and leads.')
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Send the form', 'We contact you', 'A free 30-minute demo', 'Request a demo'])
    expect(screen.getByLabelText(/^Name/)).toBeInTheDocument()
  })

  it('shows the spec 9 messages and sends nothing when invalid', async () => {
    const bodies = inquiryApi(() => HttpResponse.json({}, { status: 500 }))
    const user = userEvent.setup()
    renderDemo()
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
      await delay(300) // long enough to see the sending state on a busy machine
      return HttpResponse.json({ leadId: crypto.randomUUID(), reference: 'PL-001200' }, { status: 201 })
    })
    const user = userEvent.setup()
    renderDemo()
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
    renderDemo()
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
    renderDemo()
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
    renderDemo()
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
    renderDemo()
    await fillValidForm(user)
    await user.click(screen.getByRole('button', { name: 'Send request' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts')
  })

  it('shows server field errors next to the fields', async () => {
    inquiryApi(() =>
      HttpResponse.json({ error: { code: 'invalid', message: 'Check the highlighted fields.', fieldErrors: { phone: ['Enter a valid phone number.'] } } }, { status: 422 }),
    )
    const user = userEvent.setup()
    renderDemo()
    await fillValidForm(user)
    await user.click(screen.getByRole('button', { name: 'Send request' }))
    expect(await screen.findByText('Enter a valid phone number.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByLabelText('Phone')).toHaveFocus())
  })

  it('preselects the package from a plan link and does not jump to the Name field', async () => {
    window.history.pushState({}, '', '/demo?package=ai_receptionist')
    try {
      renderDemo()
      await waitFor(() => expect(screen.getByLabelText('Package (optional)')).toHaveValue('ai_receptionist'))
      expect(screen.getByLabelText(/^Name/)).not.toHaveFocus()
    } finally {
      window.history.pushState({}, '', '/')
    }
  })

  it('ignores a package code that is not a plan', async () => {
    window.history.pushState({}, '', '/demo?package=founding_offer')
    try {
      renderDemo()
      expect(await screen.findByLabelText('Package (optional)')).toHaveValue('')
    } finally {
      window.history.pushState({}, '', '/')
    }
  })
})
