import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PLANS } from '@pulse/shared'
import { ASSISTANT_DETAILS } from '../features/landing/content.js'
import Assistants from './Assistants.jsx'

const names = (region) =>
  within(screen.getByRole('region', { name: region })).getAllByRole('heading', { level: 3 }).map((h) => h.textContent.replace(/^\d\./, '').trim()).sort()
const plans = (soon) => PLANS.filter((p) => !!p.comingSoon === soon).map((p) => p.name).sort()

describe('/assistants', () => {
  it('lists each assistant once, under Live or Coming soon as plans.js says', () => {
    render(<Assistants />)
    expect(names('Live')).toEqual(plans(false))
    expect(names('Coming soon')).toEqual(plans(true))
  })

  it('describes every assistant in four short lines', () => {
    render(<Assistants />)
    for (const plan of PLANS) {
      const card = screen.getByRole('heading', { level: 3, name: new RegExp(plan.name) }).closest('li')
      const lines = within(card).getAllByRole('listitem').map((li) => li.textContent.trim())
      expect(lines).toEqual(ASSISTANT_DETAILS[plan.code].lines)
      expect(lines).toHaveLength(4)
    }
  })

  it('sends each live assistant to its own demo; the others only offer a demo request', () => {
    render(<Assistants />)
    const hrefs = (region) => within(screen.getByRole('region', { name: region })).getAllByRole('link').map((a) => a.getAttribute('href'))
    expect(hrefs('Live')).toEqual(['/demos#website-demo', '/demos#voice-demo', '/demos#voice-demo', '/demos#whatsapp-demo'])
    expect(hrefs('Coming soon')).toEqual(['/demo'])
  })
})
