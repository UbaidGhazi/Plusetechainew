import { describe, it, expect } from 'vitest'
import { ROLES, roleSchema } from '@pulse/shared'

describe('@pulse/shared', () => {
  it('exports the visitor and the four signed-in roles', () => {
    expect(ROLES).toEqual(['visitor', 'admin', 'lead_staff', 'owner', 'business_staff'])
  })

  it('validates roles at run time', () => {
    expect(roleSchema.parse('admin')).toBe('admin')
    expect(roleSchema.safeParse('staff').success).toBe(false)
  })
})
