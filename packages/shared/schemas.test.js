import { describe, it, expect } from 'vitest'
import {
  PLANS,
  PLAN_CODES,
  cycleFor,
  previousCycle,
  dueDateProblem,
  fieldErrors,
  inquiryFormSchema,
  inquiryRequestSchema,
  isOverdue,
  isSpamTrapFilled,
  leadListQuerySchema,
  leadPatchSchema,
  manualLeadSchema,
  faqSetSchema,
  tenantCreateSchema,
  toCsv,
} from '@pulse/shared'

const valid = { name: 'Ada Fern', email: 'ada@example.test', request: 'Please call me back.', consent: true }
const errorsFor = (input) => {
  const r = inquiryFormSchema.safeParse(input)
  return r.success ? {} : fieldErrors(r.error)
}

describe('inquiry form (spec 9 table)', () => {
  it('accepts a valid inquiry and normalises email', () => {
    const r = inquiryFormSchema.parse({ ...valid, email: ' ADA@Example.TEST ' })
    expect(r.email).toBe('ada@example.test')
  })

  it.each([
    ['name too short', { name: 'A' }, 'name', 'Enter your name.'],
    ['name too long', { name: 'x'.repeat(101) }, 'name', 'Enter your name.'],
    ['bad email', { email: 'nope' }, 'email', 'Enter an email or phone number.'],
    ['bad phone', { email: undefined, phone: '12' }, 'phone', 'Enter a valid phone number.'],
    ['phone too long', { phone: '1'.repeat(21) }, 'phone', 'Enter a valid phone number.'],
    ['business name too long', { businessName: 'x'.repeat(121) }, 'businessName', 'Keep it under 120 characters.'],
    ['unknown package', { package: 'founding_offer' }, 'package', 'Choose a listed package.'],
    ['empty request', { request: '   ' }, 'request', 'Tell us what you need.'],
    ['request too long', { request: 'x'.repeat(1001) }, 'request', 'Keep it under 1,000 characters.'],
    ['no consent', { consent: false }, 'consent', 'Tick the box so we can contact you.'],
  ])('%s', (_, change, field, message) => {
    expect(errorsFor({ ...valid, ...change })[field]).toContain(message)
  })

  it('requires email or phone, and accepts either one alone', () => {
    expect(errorsFor({ ...valid, email: '', phone: '' }).email).toEqual(['Enter an email or phone number.'])
    expect(errorsFor({ ...valid, email: undefined, phone: '+1 (416) 555-0100' })).toEqual({})
  })

  it('reports every problem at once, including the missing contact', () => {
    const errors = errorsFor({ name: '', email: '', phone: '', request: '', consent: false })
    expect(Object.keys(errors).sort()).toEqual(['consent', 'email', 'name', 'request'])
  })

  it('treats empty optional fields as not given', () => {
    const r = inquiryFormSchema.parse({ ...valid, phone: '', businessName: '', package: '' })
    expect(r.phone).toBeUndefined()
    expect(r.businessName).toBeUndefined()
    expect(r.package).toBeUndefined()
  })

  it('accepts only the 8 listed packages', () => {
    expect(PLAN_CODES).toHaveLength(8)
    for (const code of PLAN_CODES) expect(errorsFor({ ...valid, package: code })).toEqual({})
  })

  it('needs an idempotency key on the request', () => {
    expect(inquiryRequestSchema.safeParse(valid).success).toBe(false)
    expect(inquiryRequestSchema.safeParse({ ...valid, idempotencyKey: crypto.randomUUID() }).success).toBe(true)
  })

  it('detects the spam trap', () => {
    expect(isSpamTrapFilled({ website: '' })).toBe(false)
    expect(isSpamTrapFilled({})).toBe(false)
    expect(isSpamTrapFilled({ website: 'http://spam.example' })).toBe(true)
  })
})

describe('plans config', () => {
  it('matches the spec 9 price table and has no founding offer', () => {
    const prices = Object.fromEntries(PLANS.map((p) => [p.name, [p.monthlyCents, p.setupCents]]))
    expect(prices).toEqual({
      'Reply Studio': [2500, 0],
      'Content Studio': [3500, 0],
      'WhatsApp Lead Desk Care': [3900, 0],
      'Review Reply Desk': [4900, 0],
      'Booking Assist': [5900, 14900],
      'Website Lead Desk': [6900, 19900],
      'AI Receptionist': [7900, 14900],
      'Phone + Web Lead Desk': [9900, 29900],
    })
    expect(JSON.stringify(PLANS)).not.toMatch(/5000\b|founding/i)
    expect(new Set(PLANS.map((p) => p.version)).size).toBe(1)
  })
})

describe('leads', () => {
  it('list query applies defaults and coerces strings', () => {
    expect(leadListQuerySchema.parse({})).toMatchObject({ tab: 'all', page: 1, pageSize: 25 })
    expect(leadListQuerySchema.parse({ page: '3', overdue: 'true', status: '' })).toMatchObject({ page: 3, overdue: true })
    expect(leadListQuerySchema.safeParse({ pageSize: '500' }).success).toBe(false)
  })

  it('patch needs a version and at least one change', () => {
    expect(leadPatchSchema.safeParse({ status: 'booked' }).success).toBe(false)
    expect(leadPatchSchema.safeParse({ version: 2 }).success).toBe(false)
    expect(leadPatchSchema.safeParse({ version: 2, status: 'booked' }).success).toBe(true)
    expect(leadPatchSchema.safeParse({ version: 2, nextAction: 'x'.repeat(201) }).success).toBe(false)
  })

  it('due date is required unless Booked or Closed', () => {
    expect(dueDateProblem({ status: 'new', dueDate: null })).toMatch(/due date/)
    expect(dueDateProblem({ status: 'booked', dueDate: null })).toBeNull()
    expect(dueDateProblem({ status: 'closed', dueDate: null })).toBeNull()
    const base = { businessId: crypto.randomUUID(), name: 'Sam Reed', phone: '+1 555 010 1234', request: 'Call back' }
    expect(manualLeadSchema.safeParse(base).success).toBe(false)
    expect(manualLeadSchema.safeParse({ ...base, dueDate: '2026-12-10' }).success).toBe(true)
  })

  it('overdue means past due and not Booked or Closed', () => {
    const today = '2026-12-06'
    expect(isOverdue({ status: 'assigned', dueDate: '2026-12-05' }, today)).toBe(true)
    expect(isOverdue({ status: 'assigned', dueDate: '2026-12-06' }, today)).toBe(false)
    expect(isOverdue({ status: 'booked', dueDate: '2026-12-01' }, today)).toBe(false)
    expect(isOverdue({ status: 'closed', dueDate: null }, today)).toBe(false)
  })
})

describe('admin schemas', () => {
  it('allows at most 25 FAQs', () => {
    const items = Array.from({ length: 26 }, (_, i) => ({ question: `Q${i}?`, answer: 'A.' }))
    expect(faqSetSchema.safeParse({ approverName: 'Owner', items: items.slice(0, 25) }).success).toBe(true)
    expect(faqSetSchema.safeParse({ approverName: 'Owner', items }).success).toBe(false)
  })

  it('rejects an unknown time zone when creating a tenant', () => {
    const input = {
      name: 'Test Co', planCode: 'ai_receptionist', planVersion: '2026-12-v1', setupFeeCents: 14900,
      monthlyRateCents: 7900, allowances: { voiceMinutes: 100 }, activationDate: '2026-12-01',
      businesses: [{ name: 'Test Co', timeZone: 'Mars/Olympus' }],
    }
    expect(tenantCreateSchema.safeParse(input).success).toBe(false)
    input.businesses[0].timeZone = 'America/Vancouver'
    expect(tenantCreateSchema.parse(input)).toMatchObject({ billingDay: 1, privateException: false })
  })
})

describe('billing cycles (no rollover)', () => {
  it('starts on the billing day and ends the day before the next', () => {
    expect(cycleFor('2026-12-06', 1)).toEqual({ start: '2026-12-01', end: '2026-12-31' })
    expect(cycleFor('2026-12-14', 15)).toEqual({ start: '2026-11-15', end: '2026-12-14' })
    expect(cycleFor('2026-12-15', 15)).toEqual({ start: '2026-12-15', end: '2027-01-14' })
    expect(cycleFor('2026-01-03', 15)).toEqual({ start: '2025-12-15', end: '2026-01-14' })
    expect(cycleFor('2027-02-28', 28)).toEqual({ start: '2027-02-28', end: '2027-03-27' })
  })

  it('previous cycle ends the day before the current one starts', () => {
    expect(previousCycle('2026-12-06', 1)).toEqual({ start: '2026-11-01', end: '2026-11-30' })
    expect(previousCycle('2026-12-20', 15)).toEqual({ start: '2026-11-15', end: '2026-12-14' })
  })
})

describe('toCsv', () => {
  it('quotes cells and neutralises spreadsheet formulas', () => {
    const out = toCsv([{ a: 'He said "hi"', b: '=HYPERLINK("x")' }, { a: null, b: '-1' }], [['A', (r) => r.a], ['B', (r) => r.b]])
    expect(out).toBe('"A","B"\r\n"He said ""hi""","\'=HYPERLINK(""x"")"\r\n"","\'-1"\r\n')
  })
})
