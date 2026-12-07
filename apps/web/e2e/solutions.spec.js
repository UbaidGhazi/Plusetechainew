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

test('receptionist: business A is chosen with key 1, answers from its FAQs, and only its inbox gets the summary', async ({ page }) => {
  await page.goto('/solutions/ai-receptionist/demo')
  await expect(page.getByRole('note')).toHaveText('Sample demo. Not a real call. Sample data.')
  await page.getByRole('button', { name: 'Start the sample call' }).click()
  await page.keyboard.press('1')
  const log = page.getByRole('log')
  await expect(log).toContainText("You're through to the AI receptionist for Sample Realty")

  const box = page.getByRole('textbox', { name: 'What you say to the receptionist' })
  const say = async (text, reply) => {
    await box.fill(text)
    await box.press('Enter')
    await expect(log).toContainText(reply)
  }
  await say('What are your office hours?', 'Sample Realty is open Monday to Friday, 9 am to 5 pm.')
  await say('How much is a 2-bed condo?', "I can't answer that")
  await say('Sam Sample', 'best number')
  await say('555 010 0123', 'what\'s the call about')
  await say('Selling my condo', 'The Sample Realty team will call you back.')

  const realty = page.getByRole('region', { name: 'Inbox · Sample Realty' })
  const auto = page.getByRole('region', { name: 'Inbox · Sample Auto Shop' })
  await expect(realty).toContainText('Selling my condo')
  await expect(realty).toContainText('(555) 010-0123')
  await expect(auto).toContainText('No callback requests yet.')
  await expectTouchTargets(page)
})

test('receptionist: an invalid choice twice collects nothing', async ({ page }) => {
  await page.goto('/solutions/ai-receptionist/demo')
  await page.getByRole('button', { name: 'Start the sample call' }).click()
  await page.getByRole('button', { name: '3', exact: true }).click()
  await page.keyboard.press('9')
  await expect(page.getByRole('log')).toContainText("Sorry, we couldn't tell which business you need.")
  await expect(page.getByRole('log')).toContainText('Nothing was collected')
  await expect(page.getByRole('textbox')).toHaveCount(0)
  for (const name of ['Sample Realty', 'Sample Auto Shop']) await expect(page.getByRole('region', { name: `Inbox · ${name}` })).toContainText('No callback requests yet.')
})

test('receptionist: the sample call plays with captions and pauses', async ({ page }) => {
  await page.goto('/solutions/ai-receptionist/demo')
  const player = page.getByRole('region', { name: 'Hear a sample call' })
  await player.getByRole('button', { name: 'Play sample call' }).click()
  await expect(player).toContainText('Thanks for calling. This line is answered by an AI receptionist.')
  await player.getByRole('button', { name: 'Pause' }).click()
  await expect(player.getByRole('button', { name: 'Resume' })).toBeVisible()
})

test('website chat: a price question hands off, and the 11th message gets the form with no AI reply', async ({ page }) => {
  await page.goto('/solutions/website-lead-desk/demo')
  await page.getByRole('button', { name: 'Open chat' }).click()
  const dialog = page.getByRole('dialog', { name: 'Sample Realty chat' })
  const box = dialog.getByRole('textbox', { name: 'Your question' })
  const replies = dialog.getByRole('log').locator('li', { hasText: /^AI assistant: / })

  await box.fill('How much is the 2-bed condo?')
  await box.press('Enter')
  await expect(dialog.getByRole('form', { name: 'Leave your details' })).toBeVisible()
  await expect(dialog.getByRole('log')).toContainText('a person will follow up')
  await dialog.getByRole('button', { name: 'Back to chat' }).click()

  // One reply used by the handoff; nine more answers reach the limit of 10.
  for (let i = 0; i < 9; i++) {
    await box.fill('What are your office hours?')
    await box.press('Enter')
    await expect(replies).toHaveCount(i + 3) // greeting + handoff + answers so far
  }
  await expect(page.getByText('AI replies: 10 of 10')).toBeVisible()
  await box.fill('Where is your office located?')
  await box.press('Enter')
  await expect(dialog.getByRole('form', { name: 'Leave your details' })).toBeVisible()
  await expect(replies).toHaveCount(11)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Open chat' })).toBeFocused()
  await expectTouchTargets(page)
})

test('whatsapp: the Book button exists only in the staff view and only staff can book', async ({ page }) => {
  await page.goto('/solutions/whatsapp-lead-desk/demo')
  await expect(page.getByText('Staff reply and follow up. This is not a WhatsApp chatbot.')).toBeVisible()
  const phone = page.getByRole('region', { name: 'Customer’s phone' })
  const staff = page.getByRole('region', { name: 'Staff view · Sample Agent' })

  await phone.getByRole('textbox', { name: 'Message as the customer' }).fill('Please book me for Saturday')
  await phone.getByRole('textbox', { name: 'Message as the customer' }).press('Enter')
  await expect(staff.getByRole('listitem', { name: 'Lead L-2051, New' })).toBeVisible()
  await expect(phone.getByRole('button', { name: /^Book/ })).toHaveCount(0)

  await staff.getByRole('button', { name: 'Book: mark L-2051 as booked' }).click()
  await expect(staff.getByRole('listitem', { name: 'Lead L-2051, Booked' })).toBeVisible()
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
