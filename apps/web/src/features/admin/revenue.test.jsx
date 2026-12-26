import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Revenue } from './Revenue.jsx'

const points = [{ start: '2026-12-01', mrrCents: 21700, newAccounts: 3 }]
const revenue = { mrrCents: 21700, setupFeesThisMonthCents: 44800, weekly: points, monthly: points }

describe('Revenue', () => {
  it('shows what was paid by card, and says so when it is test money', () => {
    const byCard = { thisMonthCents: 39800, setupThisMonthCents: 29900, totalCents: 39800, test: true }
    const { rerender } = render(<Revenue revenue={{ ...revenue, byCard }} />)
    expect(screen.getByTestId('card-revenue')).toHaveTextContent('Paid by card this month: C$398, of which setup fees C$299. In total: C$398.')
    expect(screen.getByText('Test payments, no real money')).toBeInTheDocument()
    rerender(<Revenue revenue={{ ...revenue, byCard: { ...byCard, test: false } }} />)
    expect(screen.queryByText(/Test payments/)).toBeNull()
    rerender(<Revenue revenue={{ ...revenue, byCard: null }} />)
    expect(screen.queryByTestId('card-revenue')).toBeNull()
  })
})
