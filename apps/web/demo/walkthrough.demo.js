import { test, expect } from '@playwright/test'
import { DEV_AUTH, IDS } from '@pulse/db/seed-data'
import { totp } from '../../api/src/auth/totp.js'

// The demo walkthrough, in one browser page so it is one video:
//   1. a visitor sends the landing-page form
//   2. staff find the lead and follow it up by hand
//   3. the chat widget on a client site answers an approved FAQ and hands a price question to a person
//   4. an admin opens a tenant: usage with its 80% warning, channel switches, account, activity log
// Synthetic data only. Pauses give time to narrate.

const pause = (page, ms = 1500) => page.waitForTimeout(ms)

async function signIn(page, email) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(DEV_AUTH.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  if (DEV_AUTH.mfaEmails.includes(email)) {
    await page.getByLabel('6-digit code').fill(totp(DEV_AUTH.totpSecret))
    await page.getByRole('button', { name: 'Verify and sign in' }).click()
  }
  await expect(page).not.toHaveURL(/\/login/)
}

test('Deskavo walkthrough', async ({ page }) => {
  // 1. Landing page and inquiry.
  await page.goto('/subscriptions')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await pause(page, 2500)
  await page.goto('/pricing')
  await pause(page, 2500)
  await page.getByRole('link', { name: 'Request a demo of AI Receptionist' }).click()
  await pause(page, 1500)
  await page.getByLabel(/^Name/).fill('Dana Demo')
  await page.getByLabel('Email').fill('dana.demo@example.test')
  await page.getByLabel(/What do you need/).fill('Please call me about the AI receptionist.')
  await page.getByLabel(/may contact me/).check()
  await page.getByRole('button', { name: 'Send request' }).click()
  const ref = (await page.getByTestId('inquiry-reference').textContent()).trim()
  await pause(page, 2500)

  // 2. Staff follow it up.
  await page.context().clearCookies()
  await signIn(page, 'sales@pulse.test')
  await pause(page)
  await page.getByRole('searchbox', { name: /Search by reference/ }).fill(ref)
  await page.getByRole('link', { name: ref }).locator('visible=true').click()
  const drawer = page.getByRole('dialog', { name: `Lead ${ref}` })
  await expect(drawer).toBeVisible()
  await pause(page)
  await drawer.getByLabel('Owner').selectOption({ label: 'Sam Sales' })
  await drawer.getByLabel('Status').selectOption({ label: 'Assigned' })
  await drawer.getByLabel('Next action').fill('Call back Monday morning')
  await drawer.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Lead saved')).toBeVisible()
  await drawer.getByLabel('Add a note').fill('Left a voicemail.')
  await drawer.getByRole('button', { name: 'Add note' }).click()
  await pause(page, 2500)
  await page.keyboard.press('Escape')

  // 3. Chat widget on a client site.
  await page.goto('/demo/client-site')
  await pause(page)
  await page.getByRole('button', { name: 'Open chat' }).click()
  const chat = page.frameLocator('iframe[title="Chat with an AI assistant"]')
  await chat.getByLabel('Your question').fill('What are your hours?')
  await chat.getByRole('button', { name: 'Send' }).click()
  await expect(chat.getByText('We are open Monday to Friday, 9 am to 5 pm.')).toBeVisible()
  await pause(page)
  await chat.getByLabel('Your question').fill('How much would my house sell for?')
  await chat.getByRole('button', { name: 'Send' }).click()
  await expect(chat.getByRole('form', { name: 'Leave your details' })).toBeVisible()
  await pause(page, 2500)

  // 4. Admin: one channel off, usage.
  await page.context().clearCookies()
  await signIn(page, 'admin@pulse.test')
  await page.goto(`/admin/tenants/${IDS.tenants.harbour}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Harbour Group' })).toBeVisible()
  await page.getByRole('tab', { name: 'Usage' }).click()
  await pause(page, 2500)
  await page.getByRole('tab', { name: 'Channels' }).click()
  await pause(page)
  await page.getByRole('tab', { name: 'Account' }).click()
  await pause(page)
  await page.goto('/admin/activity')
  await pause(page, 3000)
})
