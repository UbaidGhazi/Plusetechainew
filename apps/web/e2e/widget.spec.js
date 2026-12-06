import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

// Section 8: the chat widget on /demo/client-site (staging build), loaded from the real API with
// the seeded Maple Grove site key. Acceptance tests 4 and 6 end to end; 5 is covered by the API
// and widget unit tests (the cap and a broken service cannot be set up from the browser).

async function expectAccessible(page, label) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }))
  expect(scrollWidth, `${label}: page scrolls sideways`).toBeLessThanOrEqual(innerWidth)
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), label).toEqual([])
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
})

async function openChat(page) {
  await page.goto('/demo/client-site')
  await expect(page.getByRole('heading', { level: 1, name: 'Maple Grove Realty' })).toBeVisible()
  await page.getByRole('button', { name: 'Open chat' }).click()
  const chat = page.frameLocator('iframe[title="Chat with an AI assistant"]')
  await expect(chat.getByText(/AI assistant for Maple Grove Realty/)).toBeVisible()
  return chat
}

async function ask(chat, question) {
  await chat.getByLabel('Your question').fill(question)
  await chat.getByRole('button', { name: 'Send' }).click()
}

test('acceptance 6: answers approved FAQs, and hands price questions to a person with nothing invented', async ({ page }, info) => {
  await page.goto('/demo/client-site')
  await expect(page.getByRole('button', { name: 'Open chat' })).toBeVisible()
  await expectAccessible(page, 'client site, chat closed')

  const chat = await openChat(page)
  await expect(chat.getByRole('heading', { name: 'Maple Grove Realty' })).toBeVisible()
  await expect(chat.getByText('AI assistant', { exact: true })).toBeVisible()
  if (page.viewportSize().width < 640) {
    const box = await page.locator('iframe[title="Chat with an AI assistant"]').boundingBox()
    expect(box.width).toBe(page.viewportSize().width) // full screen on phones
  }

  await ask(chat, 'What are your hours?')
  const log = chat.getByRole('log', { name: 'Messages' })
  await expect(log.getByText('We are open Monday to Friday, 9 am to 5 pm.')).toBeVisible()
  await expectAccessible(page, 'chat open')

  await ask(chat, 'How much would my house sell for?')
  await expect(log.getByText(/a person will follow up/)).toBeVisible()
  await expect(log.getByText(/\$\d/)).toHaveCount(0)
  const form = chat.getByRole('form', { name: 'Leave your details' })
  await expect(form.getByLabel('How can we help?')).toHaveValue('How much would my house sell for?')
  await expectAccessible(page, 'handoff form')

  await form.getByLabel('Name').fill(`Robin ${info.project.name}`)
  await form.getByLabel('Email').fill(`robin.${info.project.name}@example.test`)
  await form.getByLabel(/may contact me/).check()
  await form.getByRole('button', { name: 'Send details' }).click()
  await expect(chat.getByText(/Your reference is PL-\d+/)).toBeVisible()

  // Escape closes the panel and focus returns to the launcher.
  await page.keyboard.press('Escape')
  const launcher = page.getByRole('button', { name: 'Open chat' })
  await expect(launcher).toHaveAttribute('aria-expanded', 'false')
  await expect(launcher).toBeFocused()
})

test('acceptance 4: after 10 replies the 11th message gets the contact form, even after a reload', async ({ page }) => {
  let chat = await openChat(page)
  const log = () => chat.getByRole('log', { name: 'Messages' })
  for (let i = 1; i <= 5; i++) {
    await ask(chat, 'What are your hours?')
    await expect(log().getByText('We are open Monday to Friday, 9 am to 5 pm.')).toHaveCount(i)
  }
  // Reloading does not reset the count: it is kept on the server for this session.
  await page.reload()
  await page.getByRole('button', { name: 'Open chat' }).click()
  chat = page.frameLocator('iframe[title="Chat with an AI assistant"]')
  for (let i = 1; i <= 5; i++) {
    await ask(chat, 'What are your hours?')
    await expect(log().getByText('We are open Monday to Friday, 9 am to 5 pm.')).toHaveCount(i)
  }
  await ask(chat, 'What are your hours?')
  await expect(log().getByText(/most I can answer in one chat/)).toBeVisible()
  await expect(log().getByText('We are open Monday to Friday, 9 am to 5 pm.')).toHaveCount(5)
  await expect(chat.getByRole('form', { name: 'Leave your details' })).toBeVisible()
  await expect(chat.getByLabel('Your question')).toHaveCount(0)
})

test('the panel refuses to load on a site that is not allowed', async ({ page }) => {
  const status = await page.request.get('/widget/frame?siteKey=pk_demo_maple_7f3a2c91', { headers: { referer: 'https://evil.test/' } })
  expect(status.status()).toBe(404)
})
