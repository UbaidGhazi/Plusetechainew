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

  it('keeps Business GrowthOS apart from the plans, with its two offers', () => {
    render(<Pricing />)
    const growth = within(screen.getByRole('region', { name: 'Business GrowthOS' }))
    expect(growth.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['30-day Launch Pilot', 'Managed Growth'])
    expect(growth.getAllByText('Coming soon')).toHaveLength(2)
    expect(growth.getByText('C$2,495')).toBeInTheDocument()
    expect(growth.getByText('C$1,495')).toBeInTheDocument()
    expect(growth.getByRole('link', { name: 'Request a demo: 30-day Launch Pilot' })).toHaveAttribute('href', '/demo?package=growth_pilot')
    expect(growth.getByRole('link', { name: 'Request a demo: Managed Growth' })).toHaveAttribute('href', '/demo?package=growth_managed')
  })

  it('lists each plan’s monthly allowances in plain words', () => {
    render(<Pricing />)
    expect(screen.getByText('100 reply drafts')).toBeInTheDocument()
    expect(screen.getAllByText('200 call minutes')).toHaveLength(2) // AI Receptionist and Unified Lead Desk
  })

  it('has no comparison table and no usage limits section (removed 17 Dec 2026)', () => {
    render(<Pricing />)
    expect(screen.queryByRole('table')).toBeNull()
    expect(document.getElementById('compare')).toBeNull()
    expect(document.getElementById('limits')).toBeNull()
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
