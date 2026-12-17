import { describe, it, expect } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { PLANS, formatCad, setupText } from '@pulse/shared'
import Pricing from './Pricing.jsx'

describe('pricing page', () => {
  it('has one h1 and all 8 plans, the four available now first, with prices, setup and limits from the plans config', () => {
    render(<Pricing />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Simple monthly plans.Pick what your front desk needs.')
    const plans = within(screen.getByRole('region', { name: /Simple monthly plans/ })).getAllByRole('listitem').filter((li) => li.querySelector('h3'))
    expect(plans).toHaveLength(8)
    const ordered = [...PLANS.filter((p) => !p.comingSoon), ...PLANS.filter((p) => p.comingSoon)]
    expect(within(screen.getByRole('group', { name: 'Available now' })).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(ordered.slice(0, 4).map((p) => p.name))
    expect(within(screen.getByRole('group', { name: 'Coming soon' })).queryByRole('link', { name: /Choose this plan/ })).toBeNull()
    ordered.forEach((plan, i) => {
      const card = within(plans[i])
      expect(card.getByRole('heading', { level: 3, name: plan.name })).toBeInTheDocument()
      expect(card.getByText(formatCad(plan.monthlyCents))).toBeInTheDocument()
      expect(card.getByText(setupText(plan))).toBeInTheDocument()
      expect(card.getByText(`Monthly allowance: ${plan.limitsText}`)).toBeInTheDocument()
      expect(card.getByText(plan.comingSoon ? 'Coming soon' : 'Available now')).toBeInTheDocument()
      expect(plans[i]).toHaveAttribute('id', `plan-${plan.code}`)
      expect(card.getByRole('link', { name: `Request a demo of ${plan.name}` })).toHaveAttribute('href', `/demo?package=${plan.code}`)
    })
  })

  it('lists each plan’s monthly allowances in plain words', () => {
    render(<Pricing />)
    expect(screen.getByText('100 reply drafts')).toBeInTheDocument()
    expect(screen.getAllByText('200 call minutes')).toHaveLength(2) // AI Receptionist and Unified Lead Desk
  })

  it('compares all 8 plans in one table, with values from the plans config', () => {
    render(<Pricing />)
    const table = screen.getByRole('table', { name: 'Compare every plan' })
    const headers = within(table).getAllByRole('columnheader').map((th) => th.textContent)
    PLANS.forEach((plan) => expect(headers.some((h) => h.endsWith(plan.name))).toBe(true))

    const row = (name) => within(table).getByRole('row', { name: new RegExp(`^${name}`) })
    // A missing item shows "—" and says "Not included" to screen readers; keep the words.
    const cells = (name) => within(row(name)).getAllByRole('cell').map((td) => td.textContent.replace('—', ''))
    const ordered = [...PLANS.filter((p) => !p.comingSoon), ...PLANS.filter((p) => p.comingSoon)]
    expect(cells('Monthly')).toEqual(ordered.map((p) => formatCad(p.monthlyCents)))
    expect(cells('Setup')).toEqual(ordered.map((p) => setupText(p)))
    expect(cells('Call minutes')).toEqual(ordered.map((p) => (p.allowances.voiceMinutes ? String(p.allowances.voiceMinutes) : 'Not included')))
    expect(cells('Answers phone calls').filter((c) => c === 'Included')).toHaveLength(2)
  })

  it('has the usage limits table, saying what happens at the limit', () => {
    render(<Pricing />)
    const table = screen.getByRole('table', { name: /what happens at the limit/i })
    expect(within(table).getAllByRole('row')).toHaveLength(9)
    expect(within(table).getByText('Calls go to voicemail and your callback inbox.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'What happens at the limit →' })).toHaveAttribute('href', '#limits')
  })

  it('has a call to action and the footer, and never shows the private offer or checkout', () => {
    render(<Pricing />)
    expect(screen.getByRole('heading', { name: 'Not sure which plan fits?' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Request a demo ↗/ })).toHaveAttribute('href', '/demo')
    expect(screen.getByRole('contentinfo')).toBeInTheDocument()
    const text = document.body.textContent
    expect(text).not.toMatch(/C\$50(?![0-9])/)
    expect(text).not.toMatch(/founding/i)
    expect(text).not.toMatch(/checkout|credit card|card number|overage/i)
  })
})
