import { test, expect } from '@playwright/test'
import { DEV_AUTH, IDS } from '@pulse/db/seed-data'
import { totp } from '../../api/src/auth/totp.js'
import { loginUrl } from './loginUrl.js'

// Spec 15, acceptance test 5: "Reach chat monthly cap; break the AI service" -> fallback form.
// Runs against its own API (port 3102) started with CHAT_PROVIDER=broken, so every AI answer
// fails, and its own in-memory database, so lowering the cap cannot disturb the other tests.
// Tests run in order: the cap test changes the Maple chat limit and puts it back.

test.describe.configure({ mode: 'serial' })

const MAPLE_TENANT = IDS.tenants.maple

async function openChat(page) {
  await page.goto('/demo/client-site')
  await page.getByRole('button', { name: 'Open chat' }).click()
  const chat = page.frameLocator('iframe[title="Chat with an AI assistant"]')
  await expect(chat.getByText(/AI assistant for Maple Grove Realty/)).toBeVisible()
  return chat
}

async function ask(chat, question) {
  await chat.getByLabel('Your question').fill(question)
  await chat.getByRole('button', { name: 'Send' }).click()
}

async function sendDetails(chat, name) {
  const form = chat.getByRole('form', { name: 'Leave your details' })
  await form.getByLabel('Name').fill(name)
  await form.getByLabel('Email').fill(`${name.toLowerCase().replace(/\W+/g, '.')}@example.test`)
  await form.getByLabel(/may contact me/).check()
  await form.getByRole('button', { name: 'Send details' }).click()
  await expect(chat.getByText(/Your reference is PL-\d+/)).toBeVisible()
}

/** An admin page in its own browser context, plus a CSRF-protected API helper. */
async function adminSession(browser, baseURL) {
  const context = await browser.newContext({ baseURL })
  const page = await context.newPage()
  await page.goto(loginUrl('admin@pulse.test'))
  await page.getByLabel('Email').fill('admin@pulse.test')
  await page.getByLabel('Password').fill(DEV_AUTH.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByLabel('6-digit code').fill(totp(DEV_AUTH.totpSecret))
  await page.getByRole('button', { name: 'Verify and sign in' }).click()
  await expect(page).not.toHaveURL(/\/login/)
  const { token } = await (await page.request.get('/api/auth/csrf')).json()
  const patch = (url, data) => page.request.patch(url, { data, headers: { 'x-csrf-token': token } })
  return { context, page, patch }
}

test('acceptance 5: when the AI service fails, the visitor gets the contact form and the failure is logged', async ({ page, browser, baseURL }) => {
  const chat = await openChat(page)
  await ask(chat, 'What are your hours?')
  await expect(chat.getByText("Chat isn't available right now. Leave your details and a person will follow up.")).toBeVisible()
  await expect(chat.getByText(/We are open/)).toHaveCount(0) // no AI reply
  await expect(chat.getByText(/error|500|exception/i)).toHaveCount(0) // plain words, no error codes
  await sendDetails(chat, 'Jordan Fallback')

  const admin = await adminSession(browser, baseURL)
  await admin.page.goto('/admin/activity')
  await expect(admin.page.getByText('Chat service failed; visitor shown the contact form').first()).toBeVisible()
  await admin.context.close()
})

test('acceptance 5: at the monthly cap the visitor gets the contact form; the cap is logged', async ({ page, browser, baseURL }) => {
  const admin = await adminSession(browser, baseURL)
  const tenant = await (await admin.page.request.get(`/api/admin/tenants/${MAPLE_TENANT}`)).json()
  const channel = tenant.businesses.flatMap((b) => b.channels).find((c) => c.kind === 'web_chat')
  const original = channel.monthlyLimit
  expect((await admin.patch(`/api/admin/channels/${channel.id}`, { monthlyLimit: 0 })).status()).toBe(200)
  try {
    const chat = await openChat(page)
    await ask(chat, 'Do you help sellers?')
    await expect(chat.getByText("Chat isn't available right now. Leave your details and a person will follow up.")).toBeVisible()
    await sendDetails(chat, 'Casey Capped')

    await admin.page.goto('/admin/activity')
    await expect(admin.page.getByText(/Monthly cap reached: 0 chat sessions/).first()).toBeVisible()
  } finally {
    await admin.patch(`/api/admin/channels/${channel.id}`, { monthlyLimit: original })
    await admin.context.close()
  }
})
