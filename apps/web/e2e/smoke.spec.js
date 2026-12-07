import { test, expect } from '@playwright/test'

test('landing page loads and is hidden from search engines', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/subscriptions$/)
  await expect(page.getByRole('heading', { level: 1, name: /Stop losing customers/ })).toBeVisible()
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
})

test('unknown route shows Not found', async ({ page }) => {
  await page.goto('/does-not-exist')
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
})

test('dashboard route sends signed-out visitors to sign in', async ({ page }) => {
  await page.goto('/app/leads')
  await expect(page).toHaveURL(/\/login$/)
})

for (const path of ['/demo/client-site', '/styleguide']) {
  test(`${path} is not in production builds`, async ({ page }) => {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
  })
}
