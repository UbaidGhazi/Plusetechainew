import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { DEV_AUTH, IDS } from '@pulse/db/seed-data'
import { totp } from '../../api/src/auth/totp.js'
import { loginUrl } from './loginUrl.js'

// Section 7: admin and usage screens against the production build and the real API
// (in-memory database). Desktop and 360 px share one API, so each test leaves data usable by the next.

async function signIn(page, email) {
  await page.goto(loginUrl(email))
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(DEV_AUTH.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  if (DEV_AUTH.mfaEmails.includes(email)) {
    await page.getByLabel('6-digit code').fill(totp(DEV_AUTH.totpSecret))
    await page.getByRole('button', { name: 'Verify and sign in' }).click()
  }
  // The sign-in page has its own h1, so wait until it has been left before navigating anywhere.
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

test('admin creates a tenant and lands on its page', async ({ page }, info) => {
  await signIn(page, 'admin@pulse.test')
  await page.goto('/admin/tenants')
  await expect(page.getByRole('heading', { level: 1, name: 'Tenants' })).toBeVisible()
  await expect(page.getByText('Harbour Group').locator('visible=true').first()).toBeVisible()
  await expectAccessible(page, 'tenant list')

  const name = `Lakeside ${info.project.name}`
  await page.getByRole('button', { name: 'Create tenant' }).click()
  const dialog = page.getByRole('dialog', { name: 'Create tenant' })
  await dialog.getByLabel(/Account name/).fill(name)
  await dialog.getByLabel('Package').selectOption({ label: 'AI Receptionist' })
  await dialog.getByLabel('Business 1 name').fill(`${name} Main St`)
  await expectAccessible(page, 'create tenant dialog')
  await dialog.getByRole('button', { name: 'Create tenant' }).click()

  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Profile' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: 'Account' }).click()
  await expect(page.getByText('AI Receptionist (2026-12-v1)')).toBeVisible()
  await expectAccessible(page, 'tenant account tab')
})

test('acceptance 8: admin turns one channel off; the others stay and staff still see their leads', async ({ browser, baseURL, page }) => {
  await signIn(page, 'admin@pulse.test')
  await page.goto(`/admin/tenants/${IDS.tenants.harbour}?tab=channels`)
  const voice = page.getByRole('group', { name: 'Voice for Harbour Business A' })
  await expect(voice).toBeVisible()
  await expectAccessible(page, 'channels tab')

  // Both test projects share one API: move to whichever state the channel is not in yet.
  const offNow = (await voice.getByRole('button', { name: 'Off' }).getAttribute('aria-pressed')) === 'true'
  const target = offNow ? 'Fallback' : 'Off'
  const form = page.getByRole('group', { name: 'Web form for Harbour Business A' })
  const formStateBefore = await form.locator('[aria-pressed="true"]').textContent()

  await voice.getByRole('button', { name: target }).click()
  const confirm = page.getByRole('dialog', { name: `Turn voice ${target.toLowerCase()} for Harbour Business A?` })
  await expect(confirm).toContainText('Only this channel changes.')
  await expectAccessible(page, 'channel confirmation')
  await confirm.getByRole('button', { name: `Turn ${target.toLowerCase()}` }).click()
  await expect(voice.getByRole('button', { name: target })).toHaveAttribute('aria-pressed', 'true')
  await expect(form.locator('[aria-pressed="true"]')).toHaveText(formStateBefore)

  // The change is in the activity log.
  await page.goto('/admin/activity')
  await expect(page.getByRole('button', { name: new RegExp(`Voice turned ${target.toLowerCase()}`) }).first()).toBeVisible()
  await expectAccessible(page, 'activity log')

  // Staff of Business A still see their leads.
  const staff = await browser.newContext({ baseURL })
  const staffPage = await staff.newPage()
  await signIn(staffPage, 'a@harbour.test')
  await expect(staffPage.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()
  const total = await staffPage.evaluate(async () => (await (await fetch('/api/leads')).json()).total)
  expect(total).toBeGreaterThan(0)
  await staff.close()
})

test('step 4: the admin panel screens are reachable by keyboard and pass axe', async ({ page }) => {
  await signIn(page, 'admin@pulse.test')
  await expect(page).toHaveURL(/\/admin$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()
  await expect(page.getByRole('link', { name: /to approve$/ })).toBeVisible()
  await expectAccessible(page, 'admin overview')

  // Keyboard: the approvals line under Needs attention opens Approvals.
  await page.getByRole('link', { name: /to approve$/ }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'Approvals' })).toBeVisible()
  await expectAccessible(page, 'approvals')

  for (const [path, title] of [['/admin/plans', 'Plans and pricing'], ['/admin/usage', 'Usage'], ['/admin/users', 'Users']]) {
    await page.goto(path)
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
    await expect(page.locator('[aria-busy="true"]')).toHaveCount(0)
    await expectAccessible(page, title)
  }

  await page.goto(`/admin/tenants/${IDS.tenants.harbour}?tab=access`)
  await expect(page.getByRole('heading', { level: 2, name: 'Harbour Business A' })).toBeVisible()
  await expectAccessible(page, 'dashboard access tab')
  await page.goto(`/admin/tenants/${IDS.tenants.harbour}?tab=account`)
  await expect(page.getByRole('heading', { level: 2, name: 'Billing status' })).toBeVisible()
  await expectAccessible(page, 'account tab with billing status')
})

test('step 4: new lead staff set up two-step sign-in at their first sign-in', async ({ browser, baseURL, page }, info) => {
  await signIn(page, 'admin@pulse.test')
  await page.goto('/admin/users')
  const email = `new-${info.project.name}-${Date.now()}@pulse.test`
  await page.getByRole('button', { name: 'Create account' }).click()
  const dialog = page.getByRole('dialog', { name: 'Create an account' })
  await dialog.getByLabel('Name').fill('Nova Reed')
  await dialog.getByLabel('Work email').fill(email)
  await dialog.getByLabel('Role').selectOption('lead_staff')
  await dialog.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByText('Account created')).toBeVisible()

  const next = await browser.newContext({ baseURL })
  const p = await next.newPage()
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await p.goto('/login?as=lead')
  await p.getByLabel('Email').fill(email)
  await p.getByLabel('Password').fill(DEV_AUTH.password)
  await p.getByRole('button', { name: 'Sign in' }).click()
  await expect(p.getByRole('heading', { level: 1, name: 'Set up two-step sign-in' })).toBeVisible()
  await expectAccessible(p, 'two-step setup')
  // Every account gets its own setup key, shown on the page.
  const setupKey = (await p.locator('code').innerText()).replace(/\s/g, '')
  await p.getByLabel('6-digit code').fill(totp(setupKey))
  await p.getByRole('button', { name: 'Turn on and sign in' }).click()
  await expect(p).toHaveURL(/\/leads$/)
  await next.close()
})

test('step 6: a plan request becomes a live account only after two admin approvals', async ({ browser, baseURL, page }, info) => {
  const stamp = `${info.project.name}-${Date.now()}`
  const business = `North Bakery ${stamp}`
  const email = `owner-${stamp}@northbakery.test`
  const newPage = async () => {
    const context = await browser.newContext({ baseURL })
    const p = await context.newPage()
    await p.emulateMedia({ reducedMotion: 'reduce' })
    return { context, p }
  }

  // 1. A visitor chooses a plan on /pricing and sends the request: no account yet.
  const visitor = await newPage()
  const v = visitor.p
  await v.goto('/pricing')
  await v.getByRole('link', { name: 'Choose this plan: Website Lead Desk' }).click()
  await expect(v).toHaveURL(/\/signup\?plan=website_lead_desk$/)
  await expect(v.getByRole('heading', { level: 1, name: 'Choose a plan' })).toBeVisible()
  await expect(v.getByLabel(/^Plan/)).toHaveValue('website_lead_desk')
  await v.getByLabel(/^Your name/).fill('Nora North')
  await v.getByLabel(/^Work email/).fill(email)
  await v.getByLabel(/^Business name/).fill(business)
  await v.getByLabel(/^Time zone/).selectOption('America/Halifax')
  await v.getByRole('checkbox', { name: /Deskavo may contact me/ }).check()
  await expectAccessible(v, 'signup form')
  await v.getByRole('button', { name: 'Send plan request' }).click()
  await expect(v.getByRole('heading', { level: 1, name: 'Request received' })).toBeVisible()
  await expect(v.getByTestId('plan-request-reference')).toHaveText(/^PR-\d{6}$/)
  await expectAccessible(v, 'signup done')

  const tryOwner = await newPage()
  await tryOwner.p.goto(loginUrl(email))
  await tryOwner.p.getByLabel('Email').fill(email)
  await tryOwner.p.getByLabel('Password').fill(DEV_AUTH.password)
  await tryOwner.p.getByRole('button', { name: 'Sign in' }).click()
  await expect(tryOwner.p.getByRole('alert')).toBeVisible()
  await expect(tryOwner.p).toHaveURL(/\/login/)
  await tryOwner.context.close()
  await visitor.context.close()

  // 2. The admin approves it: the account is created and the owner invited.
  await signIn(page, 'admin@pulse.test')
  await page.goto('/admin/approvals')
  const request = page.getByRole('listitem').filter({ hasText: `Website Lead Desk for ${business}` })
  await expect(request).toBeVisible()
  await expectAccessible(page, 'approvals with a plan request')
  await request.getByRole('button', { name: 'Approve' }).click()
  const dialog = page.getByRole('dialog', { name: /Approve plan request PR-/ })
  await expect(dialog.getByLabel(/^Owner email/)).toHaveValue(email)
  await expectAccessible(page, 'approve plan request dialog')
  await dialog.getByRole('button', { name: 'Create the account' }).click()
  await expect(page.getByText('Account created')).toBeVisible()

  // 3. The owner signs in, lands on setup and submits it for activation.
  const owner = await newPage()
  const o = owner.p
  await o.goto(loginUrl(email))
  await o.getByLabel('Email').fill(email)
  await o.getByLabel('Password').fill(DEV_AUTH.password)
  await o.getByRole('button', { name: 'Sign in' }).click()
  await expect(o).toHaveURL(/\/app\/setup$/)
  await expect(o.getByRole('heading', { level: 1, name: 'Set up your account' })).toBeVisible()
  await o.getByLabel(/^Callback inbox/).fill(`callbacks-${stamp}@northbakery.test`)
  await o.getByLabel(/^Fallback destination/).fill('+1 902 555 0100')
  await o.getByLabel(/^Question/).fill('Are you open on Sundays?')
  await o.getByLabel(/^Answer/).fill('No, we are closed on Sundays.')
  await expectAccessible(o, 'setup form')
  await o.getByRole('button', { name: 'Submit for activation' }).click()
  await expect(o.getByRole('heading', { name: 'Sent for activation' })).toBeVisible()
  await o.goto('/app/leads')
  await expect(o).toHaveURL(/\/app\/setup$/)

  // 4. The admin approves the activation; the owner's dashboard opens.
  await page.goto('/admin/approvals')
  const activation = page.getByRole('listitem').filter({ hasText: business }).filter({ hasText: 'Activation' })
  await activation.getByRole('button', { name: 'Approve' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Approve and apply' }).click()
  await expect(page.getByText('Request approved')).toBeVisible()

  await o.goto('/app/setup')
  await expect(o).toHaveURL(/\/app$/)
  await expect(o.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()
  await expectAccessible(o, 'owner overview after activation')
  await owner.context.close()
})

test('staff see usage for their business and export it', async ({ page }) => {
  await signIn(page, 'a@harbour.test')
  await page.goto('/app/usage')
  await expect(page.getByRole('meter', { name: 'Voice minutes, Harbour Business A' })).toBeVisible()
  await expect(page.getByText('Harbour Business B')).toHaveCount(0)
  await expectAccessible(page, 'usage')

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Export CSV' }).click()])
  expect(download.suggestedFilename()).toMatch(/^usage-\d{4}-\d{2}-\d{2}\.csv$/)
  const text = await (await download.createReadStream()).toArray().then((chunks) => Buffer.concat(chunks).toString('utf8'))
  expect(text).toContain('Harbour Business A')
  expect(text).not.toContain('Harbour Business B')
  expect(text).not.toContain('Maple Grove')

  // Staff cannot open the admin screens.
  const status = await page.evaluate(async () => (await fetch('/api/admin/tenants')).status)
  expect(status).toBe(403)
})
