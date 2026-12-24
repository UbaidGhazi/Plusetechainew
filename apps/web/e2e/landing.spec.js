import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

// Section 4: landing page and inquiry form against the production build and the real API
// (in-memory database, see playwright.config.js). Runs at desktop and 360 px.

const PRIVATE_OFFER = /C\$50(?![0-9])/
const isNarrow = (page) => page.viewportSize().width < 1024

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/subscriptions')
  await expect(page.getByRole('heading', { level: 1, name: /Never miss a customer/ })).toBeVisible()
})

/** Every "Request a demo" button leads to the form's own page. */
async function openForm(page) {
  await page.getByRole('banner').getByRole('link', { name: 'Request a demo' }).filter({ visible: true }).first().click()
  await expect(page).toHaveURL(/\/demo$/)
  await page.getByLabel(/^Name/).waitFor()
}

async function fillForm(page, name) {
  await page.getByLabel(/^Name/).fill(name)
  await page.getByLabel('Email').fill(`${name.toLowerCase().replace(/\W+/g, '.')}@example.test`)
  await page.getByLabel(/What do you need/).fill('Please call me about the receptionist.')
  await page.getByLabel(/may contact me/).check()
}

test('passes axe and does not scroll sideways', async ({ page }) => {
  test.setTimeout(60_000)
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }))
  expect(scrollWidth, 'page scrolls sideways').toBeLessThanOrEqual(innerWidth)

  const axe = async (label) => {
    // Cards beside the current one are dimmed on purpose: in How it works, and on phones in the industries row
    // (all of its cards are checked at desktop width).
    const builder = new AxeBuilder({ page }).exclude('.how-card:not(.how-card-on)')
    if (page.viewportSize().width < 640) builder.exclude('#industries ul')
    const { violations } = await builder.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), label).toEqual([])
  }
  await axe('page')
  await openForm(page)
  await axe('demo form page')
})

test('submits an inquiry and gets the same reference for a duplicate', async ({ page }, info) => {
  const name = `Ada ${info.project.name}`
  await openForm(page)
  await fillForm(page, name)
  await page.getByRole('button', { name: 'Send request' }).click()
  const reference = page.getByTestId('inquiry-reference')
  await expect(reference).toHaveText(/PL-\d{6}/)
  const first = await reference.textContent()
  await expect(page.getByRole('heading', { name: /we have your request/ })).toBeFocused()

  await page.getByRole('button', { name: 'Send another request' }).click()
  await fillForm(page, name)
  await page.getByRole('button', { name: 'Send request' }).click()
  await expect(page.getByTestId('inquiry-reference')).toHaveText(first)
})

test('mobile menu opens, closes on Escape and returns focus', async ({ page }) => {
  test.skip(!isNarrow(page), 'menu button only shows below 1024 px')
  const button = page.getByRole('button', { name: 'Open menu' })
  await button.click()
  await expect(page.locator('#mobile-menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('#mobile-menu')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeFocused()
})

test('never shows the private C$50 offer, in the page or the build', async ({ page }) => {
  expect(await page.locator('body').innerText()).not.toMatch(PRIVATE_OFFER)

  const files = []
  const walk = (dir) =>
    readdirSync(dir).forEach((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : files.push(join(dir, f))))
  walk(resolve(import.meta.dirname, '../dist'))
  const leaks = files.filter((f) => /\.(js|css|html|txt)$/.test(f) && PRIVATE_OFFER.test(readFileSync(f, 'utf8')))
  expect(leaks).toEqual([])
})

test('public pages carry their own title, description, canonical link and preview image', async ({ page, request }) => {
  await page.goto('/pricing')
  await expect(page).toHaveTitle('Pricing and plans · Deskavo by Pulse Tech AI')
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://deskavo.ca/pricing')
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /Canadian dollars/)
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', 'https://deskavo.ca/og-image.png')
  const image = await request.get('/og-image.png')
  expect(image.ok()).toBe(true)
  expect(image.headers()['content-type']).toContain('image/png')
})

test('robots.txt blocks crawlers outside production', async ({ request }) => {
  const res = await request.get('/robots.txt')
  expect(res.ok()).toBe(true)
  expect(await res.text()).toMatch(/Disallow: \//)
})
