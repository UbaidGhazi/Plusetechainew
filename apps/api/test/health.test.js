import { describe, it, expect, afterAll } from 'vitest'
import { buildApp } from '../src/app.js'

describe('GET /api/health', () => {
  const app = buildApp()
  afterAll(() => app.close())

  it('returns ok', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ status: 'ok' })
  })

  it('returns 404 for unknown routes', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/nope' })
    expect(res.statusCode).toBe(404)
  })
})
