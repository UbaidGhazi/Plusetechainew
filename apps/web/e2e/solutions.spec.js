import { test, expect } from '@playwright/test'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

// Solutions section: the three demo flows against the production build and the real API (no model
// key, so the API answers with the scripted provider). Runs at desktop and 360 px. Plus the build
// checks: the private offer and the model key are nowhere in the built files.

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
})

/** Every visible control on the page is at least 44 x 44 px (spec: touch targets). */
async function expectTouchTargets(page) {
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('main button, main a[href], main input:not([type="checkbox"]), main select, main textarea, main [role="switch"]')]
      .filter((el) => el.checkVisibility() && !el.closest('.sr-only'))
      .map((el) => {
        // A visually hidden switch input is covered by its 44 px label.
        const box = (el.classList.contains('sr-only') ? el.closest('label') : el).getBoundingClientRect()
        return { name: el.getAttribute('aria-label') || el.textContent.trim() || el.name, w: Math.round(box.width), h: Math.round(box.height) }
      })
      .filter((b) => b.w < 44 || b.h < 44),
  )
  expect(small).toEqual([])
}

test('the old demo pages land on the one demos page, and both chats answer as Deskavo', async ({ page }) => {
  for (const slug of ['ai-receptionist', 'website-lead-desk', 'whatsapp-lead-desk']) {
    await page.goto(`/solutions/${slug}/demo`)
    await expect(page).toHaveURL(/\/demos$/)
  }
  await expect(page.getByRole('heading', { level: 1, name: 'Talk to Deskavo. Right here.' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Start a call with Trisha/ })).toBeVisible()

  const site = page.getByRole('region', { name: 'Website Lead Desk demo' })
  await site.getByRole('textbox', { name: 'Message Deskavo' }).fill('hi, how are you?')
  await site.getByRole('textbox', { name: 'Message Deskavo' }).press('Enter')
  await expect(site).toContainText('I’m doing well, thanks for asking!')

  const wa = page.getByRole('region', { name: 'WhatsApp Lead Desk demo' })
  await wa.getByRole('textbox', { name: 'Message Deskavo on WhatsApp' }).fill('How much is it?')
  await wa.getByRole('textbox', { name: 'Message Deskavo on WhatsApp' }).press('Enter')
  await expect(wa.getByRole('img', { name: 'Read' })).toBeVisible()
  await expect(wa).toContainText(/Plans start at C\$39 a month/)
  await expectTouchTargets(page)
})

test('the built files never contain the private offer or the model key', async () => {
  const files = []
  const walk = (dir) => readdirSync(dir).forEach((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : files.push(join(dir, f))))
  walk(resolve(import.meta.dirname, '../dist'))
  const text = files.filter((f) => /\.(js|css|html|txt|json|map)$/.test(f)).map((f) => [f, readFileSync(f, 'utf8')])

  // (d) the private C$50 offer
  expect(text.filter(([, t]) => /C\$50(?![0-9])|founding/i.test(t)).map(([f]) => f)).toEqual([])

  // (e) the key's name, any Anthropic key, the SDK, and the real key value when .env has one
  const envFile = resolve(import.meta.dirname, '../../../.env')
  const key = existsSync(envFile) ? readFileSync(envFile, 'utf8').match(/^ANTHROPIC_API_KEY=(.+)$/m)?.[1]?.trim() : null
  const secrets = [/ANTHROPIC_API_KEY/, /sk-ant-/, /@anthropic-ai/, ...(key ? [key] : [])]
  expect(text.filter(([, t]) => secrets.some((s) => (typeof s === 'string' ? t.includes(s) : s.test(t)))).map(([f]) => f)).toEqual([])
})
