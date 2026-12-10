import { describe, it, expect } from 'vitest'
import { PLANS, planScreens, screensFor, unionScreens } from '@pulse/shared'

describe('plan access', () => {
  it('opens Calls only for phone plans and Chat widget only for web chat plans', () => {
    expect(planScreens('website_lead_desk')).not.toContain('calls')
    expect(planScreens('website_lead_desk')).toContain('chat_widget')
    expect(planScreens('ai_receptionist')).toContain('calls')
    expect(planScreens('ai_receptionist')).not.toContain('chat_widget')
    expect(planScreens('phone_web_lead_desk')).toEqual(expect.arrayContaining(['calls', 'chat_widget']))
    expect(planScreens('whatsapp_lead_desk_care')).not.toEqual(expect.arrayContaining(['calls']))
  })

  it('opens nothing for Coming soon plans or unknown plans', () => {
    for (const p of PLANS.filter((x) => x.comingSoon)) expect(planScreens(p.code)).toEqual([])
    expect(planScreens('nope')).toEqual([])
    expect(PLANS.filter((p) => p.comingSoon).map((p) => p.code).sort()).toEqual(
      ['booking_assist', 'content_studio', 'reply_studio', 'review_reply_desk'],
    )
  })

  it('keeps plan, billing and team away from business staff', () => {
    const sub = { planCode: 'phone_web_lead_desk', closedScreens: [] }
    expect(screensFor('owner', sub)).toEqual(expect.arrayContaining(['billing', 'team', 'businesses', 'chat_widget']))
    const staff = screensFor('business_staff', sub)
    for (const s of ['billing', 'team', 'businesses', 'chat_widget']) expect(staff).not.toContain(s)
    expect(staff).toEqual(expect.arrayContaining(['overview', 'leads', 'calls']))
  })

  it('drops screens an admin closed, and gives other roles nothing', () => {
    expect(screensFor('owner', { planCode: 'ai_receptionist', closedScreens: ['calls'] })).not.toContain('calls')
    expect(screensFor('admin', { planCode: 'ai_receptionist' })).toEqual([])
    expect(screensFor('lead_staff', { planCode: 'ai_receptionist' })).toEqual([])
    expect(screensFor('owner', null)).toEqual([])
  })

  it('shows a screen when any of the person’s businesses has it', () => {
    expect(unionScreens([['overview', 'calls'], ['overview', 'chat_widget']])).toEqual(['overview', 'calls', 'chat_widget'])
  })
})
