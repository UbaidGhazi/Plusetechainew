import { describe, it, expect } from 'vitest'
import { ROLES, roleSchema } from '@pulse/shared'

describe('@pulse/shared', () => {
  it('exports the three roles', () => {
    expect(ROLES).toEqual(['visitor', 'staff', 'admin'])
  })

  it('validates roles at run time', () => {
    expect(roleSchema.parse('admin')).toBe('admin')
    expect(roleSchema.safeParse('owner').success).toBe(false)
  })
})
