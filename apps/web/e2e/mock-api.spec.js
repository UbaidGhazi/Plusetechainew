import { test, expect } from '@playwright/test'

// The dev-only mock API runs in the browser through a service worker (VITE_MOCK_API=true).
test('mock API answers in the browser and enforces sign-in', async ({ page }) => {
  await page.goto('/subscriptions')
  await expect(page.getByRole('heading', { level: 1, name: /Stop losing customers/ })).toBeVisible()

  const results = await page.evaluate(async () => {
    const call = async (path, init) => {
      const res = await fetch(`/api${path}`, { headers: { 'Content-Type': 'application/json' }, ...init })
      return { status: res.status, body: await res.json().catch(() => null) }
    }
    const before = await call('/me')
    const login = await call('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'a@harbour.test', password: 'demo' }),
    })
    const leads = await call('/leads')
    const widget = await call('/widget/config?siteKey=pk_demo_maple_7f3a2c91')
    return { before, login, leads, widget }
  })

  expect(results.before.status).toBe(401)
  expect(results.login.status).toBe(200)
  expect(results.login.body.user.name).toBe('Hana Lee')
  expect(results.leads.status).toBe(200)
  expect(results.leads.body.total).toBe(30)
  expect(results.widget.body.businessName).toBe('Maple Grove Realty')
})
