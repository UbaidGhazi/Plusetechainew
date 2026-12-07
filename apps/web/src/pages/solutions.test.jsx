import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { SOLUTIONS, planByCode, priceLine, setupText } from '@pulse/shared'
import { AT_LIMIT } from '../features/landing/content.js'
import { PRODUCTS } from '../features/solutions/content.js'
import Solutions from './Solutions.jsx'
import Solution from './Solution.jsx'

function renderAt(path) {
  const router = createMemoryRouter(
    [
      { path: '/solutions', element: <Solutions /> },
      { path: '/solutions/:slug', element: <Solution /> },
    ],
    { initialEntries: [path] },
  )
  render(<RouterProvider router={router} />)
}

describe('/solutions', () => {
  it('shows three cards with prices from the plans config, Learn more and Try the demo', () => {
    renderAt('/solutions')
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    for (const s of SOLUTIONS) {
      const plan = planByCode(s.planCode)
      const card = screen.getByRole('heading', { level: 2, name: plan.name }).closest('li')
      expect(within(card).getByText(priceLine(plan))).toBeInTheDocument()
      expect(within(card).getByRole('link', { name: `Learn more about ${plan.name}` })).toHaveAttribute('href', `/solutions/${s.slug}`)
      expect(within(card).getByRole('link', { name: `Try the demo: ${plan.name}` })).toHaveAttribute('href', `/solutions/${s.slug}/demo`)
    }
  })
})

describe.each(SOLUTIONS.map((s) => [s.slug, s]))('/solutions/%s', (slug, solution) => {
  const plan = planByCode(solution.planCode)

  it('shows the price, what it does and never does, limits, how it works and services', () => {
    renderAt(`/solutions/${slug}`)
    expect(screen.getByRole('heading', { level: 1, name: plan.name })).toBeInTheDocument()
    expect(screen.getByTestId('product-price')).toHaveTextContent(priceLine(plan))
    for (const name of ['What it does', 'What it never does', 'Limits', 'How it works', 'Setup, integration and training', 'Questions']) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeInTheDocument()
    }
    PRODUCTS[slug].never.forEach((item) => expect(screen.getByText(item)).toBeInTheDocument())
    const limits = screen.getByRole('region', { name: 'Limits' })
    expect(within(limits).getByText(AT_LIMIT[plan.code])).toBeInTheDocument()
    expect(within(limits).getByText(setupText(plan))).toBeInTheDocument()
    for (const name of ['Consulting', 'Integration', 'Training']) {
      expect(screen.getByRole('heading', { level: 3, name })).toBeInTheDocument()
    }
  })

  it('links Request a demo to the form with this plan and Try the demo to the demo page', () => {
    renderAt(`/solutions/${slug}`)
    expect(screen.getByRole('link', { name: `Request a demo of ${plan.name}` })).toHaveAttribute('href', `/subscriptions?package=${plan.code}#demo`)
    expect(screen.getByRole('link', { name: `Try the demo: ${plan.name}` })).toHaveAttribute('href', `/solutions/${slug}/demo`)
  })

  it('opens one FAQ at a time, with numbers filled in from the plans config', async () => {
    const user = userEvent.setup()
    renderAt(`/solutions/${slug}`)
    const [first, second] = PRODUCTS[slug].faqs
    const q1 = screen.getByRole('button', { name: new RegExp(first.q.replace(/\{\w+\}/g, '.*').replace(/\?/g, '\\?')) })
    expect(q1).toHaveAttribute('aria-expanded', 'false')
    await user.click(q1)
    expect(q1).toHaveAttribute('aria-expanded', 'true')
    await user.click(screen.getByRole('button', { name: new RegExp(second.q.replace(/\?/g, '\\?')) }))
    expect(q1).toHaveAttribute('aria-expanded', 'false')
    expect(document.body.textContent).not.toMatch(/\{\w+\}/) // no unfilled placeholders
  })
})

describe('unknown solution', () => {
  it('shows Not found', () => {
    renderAt('/solutions/nope')
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
  })
})
