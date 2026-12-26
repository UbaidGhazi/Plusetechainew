import { test, expect } from '@playwright/test'
import { cp, mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { prerenderPages } from '../scripts/prerender.js'

// The landing-page prerender (plan Section 11), run on a copy of the build the other tests use.

const DIST = fileURLToPath(new URL('../dist/', import.meta.url))
const PRIVATE_OFFER = /C\$50(?![0-9])/

test('writes the landing page as ready-made HTML and leaves the app shell alone', async ({ browser }) => {
  const copy = await mkdtemp(path.join(tmpdir(), 'pulse-prerender-'))
  await cp(DIST, copy, { recursive: true })
  const { file, shellFile, pages } = await prerenderPages({ distDir: copy })
  const html = pages['/']

  expect(path.relative(copy, file)).toBe('index.html')
  expect(html).toContain('<div id="root" data-prerendered="/">')
  expect(html).toMatch(/<h1[^>]*>[^<]*Never miss a customer/)
  expect(html).not.toMatch(PRIVATE_OFFER)
  expect(html).toMatch(/<script type="module"[^>]*src="\/assets\/index-/) // the app still loads and takes over
  // Search and link previews read the head without JavaScript (src/lib/seo.js, website review step 9).
  expect(html).toContain('<title>Deskavo · AI for service businesses</title>')
  expect(html).toMatch(/<link rel="canonical" href="https:\/\/deskavo\.ca\/"/)
  expect(html).toMatch(/<meta property="og:url" content="https:\/\/deskavo\.ca\/"/)
  expect(html).toMatch(/<meta property="og:image" content="https:\/\/deskavo\.ca\/og-image\.png"/)
  expect(html.match(/<meta name="description"/g)).toHaveLength(1) // replaced, not added twice
  // The other public pages too, each with its own title and address.
  for (const [pagePath, page] of Object.entries(pages)) {
    expect(page).toContain(`data-prerendered="${pagePath}"`)
    expect(page).toContain(`rel="canonical" href="https://deskavo.ca${pagePath}"`)
    expect(page).toMatch(/<h1/)
    expect(page).not.toMatch(PRIVATE_OFFER)
  }
  expect(new Set(Object.values(pages).map((page) => page.match(/<title>[^<]*/)[0])).size).toBe(Object.keys(pages).length)
  // Every other route keeps the empty shell, so app pages never flash landing content.
  expect(await readFile(shellFile, 'utf8')).toContain('<div id="root"></div>')

  // Without JavaScript, the content is already there, with the link to the pricing page.
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await page.setContent(html.replace(/<script[^>]*>[\s\S]*?<\/script>/g, ''))
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Never miss a customer')
  await expect(page.getByRole('link', { name: 'Explore plans' })).toHaveAttribute('href', '/pricing')
  await expect(page.locator('#why .opacity-0')).toHaveCount(0) // nothing left hidden for a scroll animation
  await context.close()
})

for (const reducedMotion of ['no-preference', 'reduce']) {
  test(`the app takes the ready-made page over without redrawing it (motion: ${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion })
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message)) // React reports a mismatch here
    await page.route('**/assets/index-*.js', async (route) => {
      await page.evaluate(() => (globalThis.document.querySelector('h1').readyMade = true)) // marked before the app starts
      await route.continue()
    })
    await page.goto('/')
    await expect(page.locator('#first-paint')).toHaveCount(0) // the app has started
    await page.waitForTimeout(500)
    expect(await page.evaluate(() => globalThis.document.querySelector('h1').readyMade)).toBe(true)
    expect(errors).toEqual([])
  })
}
