import { z } from 'zod'

// Shared between web and API. Zod schemas are added in Section 3.
export const ROLES = Object.freeze(['visitor', 'staff', 'admin'])
export const roleSchema = z.enum(ROLES)
