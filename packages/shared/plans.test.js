import { describe, it, expect } from 'vitest'
import { SOLUTIONS, planByCode, priceLine, solutionBySlug } from '@pulse/shared'

describe('solutions', () => {
  it('ties each of the three products to a real plan', () => {
    expect(SOLUTIONS.map((s) => s.slug)).toEqual(['ai-receptionist', 'website-lead-desk', 'whatsapp-lead-desk'])
    for (const s of SOLUTIONS) expect(planByCode(s.planCode)).not.toBeNull()
    expect(solutionBySlug('nope')).toBeNull()
  })

  it('reads the price line from the plans config', () => {
    expect(priceLine(planByCode('ai_receptionist'))).toBe('C$79/month + C$149 setup')
    expect(priceLine(planByCode('website_lead_desk'))).toBe('C$69/month + C$199 setup')
    expect(priceLine(planByCode('whatsapp_lead_desk_care'))).toBe('C$39/month + C$500 full setup')
  })
})
