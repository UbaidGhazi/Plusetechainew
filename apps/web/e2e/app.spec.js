import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { DEV_AUTH, IDS } from '@pulse/db/seed-data'
import { totp } from '../../api/src/auth/totp.js'
import { loginUrl } from './loginUrl.js'

// Step 3: the business dashboard (/app) against the production build and the real API. Read-only,
// so desktop and 360 px can share one API. Each screen: its heading, no sideways scroll, no axe issues.

async function signIn(page, email) {
  await page.goto(loginUrl(email))
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(DEV_AUTH.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  if (DEV_AUTH.mfaEmails.includes(email)) {
    await page.getByLabel('6-digit code').fill(totp(DEV_AUTH.totpSecret))
    await page.getByRole('button', { name: 'Verify and sign in' }).click()
  }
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

test('an AI Receptionist owner opens every screen of their plan', async ({ page }) => {
  await signIn(page, 'both@harbour.test')
  await expect(page).toHaveURL(/\/app$/)
  const screens = [
    ['/app', 'Overview'],
    ['/app/calls', 'Calls'],
    ['/app/businesses', 'Businesses'],
    [`/app/businesses/${IDS.businesses.harbourA}`, 'Harbour Business A'],
    ['/app/agents', 'Agents'],
    ['/app/billing', 'Plan and billing'],
    ['/app/team', 'Team'],
    ['/app/settings', 'Settings'],
  ]
  for (const [path, title] of screens) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0)
    await expectAccessible(page, path)
  }
  await page.goto('/app/chat-widget')
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
})

test('a Website Lead Desk owner has the chat widget and no calls', async ({ page }) => {
  await signIn(page, 'staff@maplegrove.test')
  await page.goto('/app/chat-widget')
  await expect(page.getByRole('heading', { level: 1, name: 'Chat widget' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Maple Grove Realty' })).toBeVisible()
  await expectAccessible(page, 'chat widget')
  await page.goto('/app/calls')
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
  const calls = await page.request.get('/api/app/calls')
  expect(calls.status()).toBe(404)
})

test('business staff cannot reach owner screens, on screen or through the API', async ({ page }) => {
  await signIn(page, 'a@harbour.test')
  for (const path of ['/app/billing', '/app/team', '/app/businesses']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
  }
  for (const path of ['/api/app/billing', '/api/app/team', '/api/app/businesses']) {
    expect((await page.request.get(path)).status(), path).toBe(404)
  }
})

test('the invite dialog works from the keyboard', async ({ page }) => {
  await signIn(page, 'both@harbour.test')
  await page.goto('/app/team')
  const invite = page.getByRole('button', { name: 'Invite staff' })
  await invite.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Invite a staff member' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByLabel('Name')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(invite).toBeFocused()
})
