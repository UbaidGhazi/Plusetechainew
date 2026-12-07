import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { DEV_AUTH, IDS } from '@pulse/db/seed-data'
import { nextBusinessDay, todayIn } from '@pulse/shared'
import { totp } from '../../api/src/auth/totp.js'
import { formatDate } from '../src/features/leads/labels.js'

// Section 6 "done when": spec acceptance tests 1, 3 and 7, against the production build and the
// real API (in-memory database). Desktop and 360 px.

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

test('acceptance 1: a landing-page inquiry becomes one lead that staff follow up by hand', async ({ page }, info) => {
  // Visitor sends the form.
  await page.goto('/subscriptions#demo') // #demo opens the demo request form
  const name = `Dana ${info.project.name}`
  await page.getByLabel(/^Name/).fill(name)
  await page.getByLabel('Email').fill(`dana.${info.project.name}@example.test`)
  await page.getByLabel(/What do you need/).fill('Please call me about the lead tracker.')
  await page.getByLabel(/may contact me/).check()
  await page.getByRole('button', { name: 'Send request' }).click()
  const ref = (await page.getByTestId('inquiry-reference').textContent()).trim()

  // Pulse sales staff find exactly one lead with that reference, due the next business day.
  await page.context().clearCookies()
  await signIn(page, 'sales@pulse.test')
  await page.getByRole('searchbox', { name: /Search by reference/ }).fill(ref)
  await expect(page).toHaveURL(new RegExp(`q=${ref}`))
  const link = page.getByRole('link', { name: ref }).locator('visible=true')
  await expect(link).toHaveCount(1)
  await expectAccessible(page, 'leads list')

  await link.click()
  const drawer = page.getByRole('dialog', { name: `Lead ${ref}` })
  await expect(drawer).toBeVisible()
  await expect(drawer.getByText('Web form', { exact: true })).toBeVisible()
  await expect(drawer.getByLabel('Due date')).toHaveValue(nextBusinessDay(todayIn('America/Toronto')))
  await expectAccessible(page, 'lead drawer')

  // Manual follow-up: owner, status, next action, a note.
  await drawer.getByLabel('Owner').selectOption({ label: 'Sam Sales' })
  await drawer.getByLabel('Status').selectOption({ label: 'Assigned' })
  await drawer.getByLabel('Next action').fill('Call back Monday morning')
  await drawer.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Lead saved')).toBeVisible()
  await expect(drawer.getByText('Assigned to Sam Sales')).toBeVisible()
  await expect(drawer.getByText('Status changed from New to Assigned')).toBeVisible()

  await drawer.getByLabel('Add a note').fill('Left a voicemail.')
  await drawer.getByRole('button', { name: 'Add note' }).click()
  await expect(drawer.getByText('Left a voicemail.')).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)
  await expect(page.getByText(formatDate(nextBusinessDay(todayIn('America/Toronto')))).locator('visible=true').first()).toBeVisible()
})

test('acceptance 3: leads past their due date are labelled Overdue and listed first', async ({ page }) => {
  await signIn(page, 'a@harbour.test')
  await expect(page.getByRole('button', { name: /^Overdue/ })).toBeVisible()
  // Wait for the Overdue list itself; the previous list stays on screen until it arrives.
  const overdueList = page.waitForResponse((r) => r.url().includes('/api/leads?') && r.url().includes('tab=overdue'))
  await page.getByRole('button', { name: /^Overdue/ }).click()
  await expect(page).toHaveURL(/tab=overdue/)
  await overdueList
  await expect(page.getByRole('button', { name: /^Overdue/ })).toHaveAttribute('aria-pressed', 'true')
  const rows = page.getByRole('table', { name: 'Leads' }).getByRole('row')
  if (page.viewportSize().width >= 768) {
    await expect(rows.nth(1)).toContainText('Overdue')
    const count = await rows.count()
    for (let i = 1; i < count; i++) await expect(rows.nth(i)).toContainText('Overdue')
  } else {
    await expect(page.getByRole('list', { name: 'Leads' }).getByRole('listitem').first()).toContainText('Overdue')
  }
})

test("acceptance 7: another business's lead is not found, and nothing leaks", async ({ browser, baseURL, page }) => {
  // Omar can see Business B, so he can tell us a real B lead id.
  const omar = await browser.newContext({ baseURL })
  const omarPage = await omar.newPage()
  await signIn(omarPage, 'both@harbour.test')
  const lead = await omarPage.evaluate(async (businessId) => (await (await fetch(`/api/leads?businessId=${businessId}`)).json()).items[0], IDS.businesses.harbourB)
  await omar.close()

  // Hana belongs to Business A only.
  await signIn(page, 'a@harbour.test')
  await page.goto(`/app/leads/${lead.id}`)
  await expect(page.getByText('Lead not found')).toBeVisible()
  await expect(page.getByText(lead.contact.name)).toHaveCount(0)
  await expect(page.getByText(lead.ref)).toHaveCount(0)
  const status = await page.evaluate(async (id) => (await fetch(`/api/leads/${id}`)).status, lead.id)
  expect(status).toBe(404)
})

test('Export CSV downloads only the leads the user may see', async ({ page }) => {
  await signIn(page, 'a@harbour.test')
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Export CSV' }).click()])
  expect(download.suggestedFilename()).toMatch(/^leads-\d{4}-\d{2}-\d{2}\.csv$/)
  const text = await (await download.createReadStream()).toArray().then((chunks) => Buffer.concat(chunks).toString('utf8'))
  expect(text).toContain('Harbour Business A')
  expect(text).not.toContain('Harbour Business B')
  expect(text).not.toContain('Maple Grove')
})
