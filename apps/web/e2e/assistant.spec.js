import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

// The Deskavo assistant on Deskavo's own public pages, against the production build and the real
// API (no model key, so the API picks answers with the scripted provider). Desktop and 360 px.

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
})

const launcher = (page) => page.getByRole('button', { name: 'Chat with the Deskavo assistant' })

test('answers from Deskavo’s approved answers, points pricing to /pricing and hands off the rest', async ({ page }) => {
  test.setTimeout(60_000)
  await page.goto('/subscriptions')
  await launcher(page).click()
  const panel = page.getByRole('dialog', { name: 'Deskavo' })
  await expect(panel.getByText('How can I help you today?')).toBeVisible()
  const box = panel.getByRole('textbox', { name: 'Your question' })
  await expect(box).toBeFocused()

  await box.fill('Which channels do you work with?')
  await box.press('Enter')
  await expect(panel.getByText('Phone calls, your website chat and WhatsApp.', { exact: false })).toBeVisible()

  await box.fill('How much does it cost?')
  await box.press('Enter')
  await expect(panel.getByRole('link', { name: 'View pricing' })).toHaveAttribute('href', '/pricing')

  await box.fill('Can you fix my roof?')
  await box.press('Enter')
  await expect(panel.getByRole('link', { name: 'Request a demo' })).toBeVisible()

  // Every control is a 44 px touch target (links inside a sentence are exempt, as in WCAG 2.5.8); the panel passes axe and the page doesn't scroll sideways.
  const small = await panel.evaluate((el) =>
    [...el.querySelectorAll('button, a, textarea')]
      .filter((n) => n.offsetParent !== null && !n.closest('p'))
      .map((n) => ({ name: n.getAttribute('aria-label') || n.textContent.trim(), ...n.getBoundingClientRect().toJSON() }))
      .filter((r) => r.width < 44 || r.height < 44)
      .map((r) => `${r.name} ${Math.round(r.width)}x${Math.round(r.height)}`),
  )
  expect(small).toEqual([])
  const { violations } = await new AxeBuilder({ page }).include('[role="dialog"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

  // The handoff link opens the demo request form; the assistant closes.
  await panel.getByRole('link', { name: 'Request a demo' }).click()
  await expect(page.getByRole('dialog', { name: 'Request a demo' })).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Deskavo' })).toHaveCount(0)
})

test('shows on the public pages, not on the demo pages or sign-in', async ({ page }) => {
  for (const path of ['/subscriptions', '/pricing', '/solutions', '/solutions/ai-receptionist']) {
    await page.goto(path)
    await expect(launcher(page), path).toBeVisible()
  }
  for (const path of ['/solutions/ai-receptionist/demo', '/login']) {
    await page.goto(path)
    await expect(page.getByRole('main')).toBeVisible()
    await expect(launcher(page), path).toHaveCount(0)
  }
})
