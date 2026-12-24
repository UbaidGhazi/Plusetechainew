import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { DEV_AUTH } from '@pulse/db/seed-data'
import { totp } from '../../api/src/auth/totp.js'
import { loginUrl } from './loginUrl.js'

// Section 5: sign-in, roles and the dashboard shell against the production build and the real
// API (dev sign-in provider, in-memory database; see playwright.config.js). Desktop and 360 px.

const isNarrow = (page) => page.viewportSize().width < 768

async function signIn(page, email, { mfa = false } = {}) {
  await page.goto(loginUrl(email))
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(DEV_AUTH.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  if (mfa) {
    const code = page.getByLabel('6-digit code')
    await expect(code).toBeFocused()
    await code.fill(totp(DEV_AUTH.totpSecret))
    await page.getByRole('button', { name: 'Verify and sign in' }).click()
  }
}

async function expectAccessible(page, label) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }))
  expect(scrollWidth, `${label}: page scrolls sideways`).toBeLessThanOrEqual(innerWidth)
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), label).toEqual([])
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
})

test('wrong details get one generic message', async ({ page }) => {
  await page.goto('/login')
  await expectAccessible(page, 'login')
  await page.getByLabel('Email').fill('a@harbour.test')
  await page.getByLabel('Password').fill('wrong')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toHaveText(/That email and password do not match/)
})

test('business staff sign in, see their shell, and sign out', async ({ page, context }) => {
  await signIn(page, 'a@harbour.test')
  await expect(page).toHaveURL(/\/app$/)
  await expect(page.getByTestId('workspace-name')).toHaveText('Harbour Business A')

  // The session is an HTTP-only cookie that page scripts cannot read.
  const cookie = (await context.cookies()).find((c) => c.name === 'pulse_session')
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/api' })
  expect(await page.evaluate(() => document.cookie)).not.toContain('pulse_session')
  expect(await page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage))).not.toContain(cookie.value)

  await expectAccessible(page, 'dashboard')
  await page.getByRole('button', { name: /^Hana Lee\s*, account menu$/ }).click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/login$/)
  await page.goto('/app/leads')
  await expect(page).toHaveURL(/\/login$/)
})

test('admins enter an MFA code and see the admin pages', async ({ page }) => {
  await signIn(page, 'admin@pulse.test', { mfa: true })
  await expect(page).toHaveURL(/\/admin$/)
  await expect(page.getByTestId('workspace-name')).toHaveText('Deskavo admin')
  if (!isNarrow(page)) {
    const nav = page.getByRole('navigation', { name: 'Dashboard' })
    await expect(nav.getByRole('link')).toHaveText([/^Overview/, /^Leads/, /^Businesses/, /^All agents/, /^Website agent/, /^WhatsApp/, /^Voice agent/, /^Plans/, /^Usage/, /^Approvals/, /^Users/, /^Activity/])
  }
})

test('lead staff land in the lead panel and cannot open /app or /admin', async ({ page }) => {
  await signIn(page, 'sales@pulse.test', { mfa: true })
  await expect(page).toHaveURL(/\/leads$/)
  await expect(page.getByTestId('workspace-name')).toHaveText('Deskavo lead panel')
  for (const path of ['/app/leads', '/admin/tenants']) {
    await page.goto(path)
    await expect(page).toHaveURL(/\/leads$/)
  }
})

test('a Website Lead Desk owner has no Calls screen, and the URL answers "not found"', async ({ page }) => {
  await signIn(page, 'staff@maplegrove.test')
  await expect(page).toHaveURL(/\/app$/)
  await page.goto('/app/calls')
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible()
  await expectAccessible(page, 'screen outside the plan')
})

test('business staff cannot open admin or lead panel pages, and the API refuses writes without the CSRF token', async ({ page }) => {
  await signIn(page, 'a@harbour.test')
  await expect(page).toHaveURL(/\/app$/)
  await page.goto('/admin/tenants')
  await expect(page).toHaveURL(/\/app$/)
  await page.goto('/leads')
  await expect(page).toHaveURL(/\/app$/)

  const statuses = await page.evaluate(async () => {
    const noToken = await fetch('/api/auth/logout', { method: 'POST' })
    const me = await fetch('/api/me')
    return { noToken: noToken.status, code: (await noToken.json()).error.code, me: me.status }
  })
  expect(statuses).toEqual({ noToken: 403, code: 'csrf_failed', me: 200 })
})

test('suspended accounts see the support message', async ({ page }) => {
  await signIn(page, 'leo@maplegrove.test')
  await expect(page.getByRole('alert')).toHaveText(/This account is suspended\. Contact Deskavo support/)
})

test('the mobile drawer works by keyboard', async ({ page }) => {
  test.skip(!isNarrow(page), 'the drawer replaces the sidebar below 768 px')
  await signIn(page, 'a@harbour.test')
  await expect(page).toHaveURL(/\/app$/)
  const open = page.getByRole('button', { name: 'Open navigation' })
  await open.focus()
  await page.keyboard.press('Enter')
  const drawer = page.getByRole('dialog', { name: 'Menu' })
  await expect(drawer).toBeVisible()
  await expectAccessible(page, 'drawer')
  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)
  await expect(open).toBeFocused()

  await open.click()
  await drawer.getByRole('link', { name: 'Usage' }).click()
  await expect(page).toHaveURL(/\/app\/usage$/)
  await expect(drawer).toHaveCount(0)
})
