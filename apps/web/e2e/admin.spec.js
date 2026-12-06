import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { DEV_AUTH, IDS } from '@pulse/db/seed-data'
import { totp } from '../../api/src/auth/totp.js'

// Section 7: admin and usage screens against the production build and the real API
// (in-memory database). Desktop and 360 px share one API, so each test leaves data usable by the next.

async function signIn(page, email) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(DEV_AUTH.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  if (DEV_AUTH.mfaEmails.includes(email)) {
    await page.getByLabel('6-digit code').fill(totp(DEV_AUTH.totpSecret))
    await page.getByRole('button', { name: 'Verify and sign in' }).click()
  }
  // The sign-in page has its own h1, so wait until it has been left before navigating anywhere.
  await expect(page).not.toHaveURL(/\/login/)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
}

async function expectAccessible(page, label) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }))
  expect(scrollWidth, `${label}: page scrolls sideways`).toBeLessThanOrEqual(innerWidth)
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), label).toEqual([])
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
})

test('admin creates a tenant and lands on its page', async ({ page }, info) => {
  await signIn(page, 'admin@pulse.test')
  await page.goto('/admin/tenants')
  await expect(page.getByRole('heading', { level: 1, name: 'Tenants' })).toBeVisible()
  await expect(page.getByText('Harbour Group').locator('visible=true').first()).toBeVisible()
  await expectAccessible(page, 'tenant list')

  const name = `Lakeside ${info.project.name}`
  await page.getByRole('button', { name: 'Create tenant' }).click()
  const dialog = page.getByRole('dialog', { name: 'Create tenant' })
  await dialog.getByLabel(/Account name/).fill(name)
  await dialog.getByLabel('Package').selectOption({ label: 'AI Receptionist' })
  await dialog.getByLabel('Business 1 name').fill(`${name} Main St`)
  await expectAccessible(page, 'create tenant dialog')
  await dialog.getByRole('button', { name: 'Create tenant' }).click()

  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Profile' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: 'Account' }).click()
  await expect(page.getByText('AI Receptionist (2026-12-v1)')).toBeVisible()
  await expectAccessible(page, 'tenant account tab')
})

test('acceptance 8: admin turns one channel off; the others stay and staff still see their leads', async ({ browser, baseURL, page }) => {
  await signIn(page, 'admin@pulse.test')
  await page.goto(`/admin/tenants/${IDS.tenants.harbour}?tab=channels`)
  const voice = page.getByRole('group', { name: 'Voice for Harbour Business A' })
  await expect(voice).toBeVisible()
  await expectAccessible(page, 'channels tab')

  // Both test projects share one API: move to whichever state the channel is not in yet.
  const offNow = (await voice.getByRole('button', { name: 'Off' }).getAttribute('aria-pressed')) === 'true'
  const target = offNow ? 'Fallback' : 'Off'
  const form = page.getByRole('group', { name: 'Web form for Harbour Business A' })
  const formStateBefore = await form.locator('[aria-pressed="true"]').textContent()

  await voice.getByRole('button', { name: target }).click()
  const confirm = page.getByRole('dialog', { name: `Turn voice ${target.toLowerCase()} for Harbour Business A?` })
  await expect(confirm).toContainText('Only this channel changes.')
  await expectAccessible(page, 'channel confirmation')
  await confirm.getByRole('button', { name: `Turn ${target.toLowerCase()}` }).click()
  await expect(voice.getByRole('button', { name: target })).toHaveAttribute('aria-pressed', 'true')
  await expect(form.locator('[aria-pressed="true"]')).toHaveText(formStateBefore)

  // The change is in the activity log.
  await page.goto('/admin/activity')
  await expect(page.getByRole('button', { name: new RegExp(`Voice turned ${target.toLowerCase()}`) }).first()).toBeVisible()
  await expectAccessible(page, 'activity log')

  // Staff of Business A still see their leads.
  const staff = await browser.newContext({ baseURL })
  const staffPage = await staff.newPage()
  await signIn(staffPage, 'a@harbour.test')
  await expect(staffPage.getByRole('heading', { level: 1, name: 'Leads' })).toBeVisible()
  const total = await staffPage.evaluate(async () => (await (await fetch('/api/leads')).json()).total)
  expect(total).toBeGreaterThan(0)
  await staff.close()
})

test('staff see usage for their business and export it', async ({ page }) => {
  await signIn(page, 'a@harbour.test')
  await page.goto('/app/usage')
  await expect(page.getByRole('meter', { name: 'Voice minutes, Harbour Business A' })).toBeVisible()
  await expect(page.getByText('Harbour Business B')).toHaveCount(0)
  await expectAccessible(page, 'usage')

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Export CSV' }).click()])
  expect(download.suggestedFilename()).toMatch(/^usage-\d{4}-\d{2}-\d{2}\.csv$/)
  const text = await (await download.createReadStream()).toArray().then((chunks) => Buffer.concat(chunks).toString('utf8'))
  expect(text).toContain('Harbour Business A')
  expect(text).not.toContain('Harbour Business B')
  expect(text).not.toContain('Maple Grove')

  // Staff cannot open the admin screens.
  const status = await page.evaluate(async () => (await fetch('/api/admin/tenants')).status)
  expect(status).toBe(403)
})
