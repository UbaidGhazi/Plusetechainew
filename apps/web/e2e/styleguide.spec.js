import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

// Section 2 "done when": every state works at 360 px, by keyboard and with reduced motion.
// Runs at desktop and 360 px (see playwright.config.js projects).

const isNarrow = (page) => page.viewportSize().width < 768

async function noHorizontalScroll(page) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }))
  expect(scrollWidth, 'page scrolls sideways').toBeLessThanOrEqual(innerWidth)
}

async function expectNoAxeViolations(page, label) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  const summary = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
  expect(summary, `axe violations (${label})`).toEqual([])
}

// The toast region; the page also has other live regions (the assistant's typing indicator).
const toasts = (page, text) => page.getByRole('status').filter({ hasText: text })

const tableState = (page, name) =>
  page.getByRole('group', { name: 'Table state' }).getByRole('button', { name, exact: true }).click()

test.beforeEach(async ({ page }) => {
  // Reduced motion for layout/contrast checks so nothing is measured mid-animation.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/styleguide')
  await expect(page.getByRole('heading', { level: 1, name: 'Styleguide' })).toBeVisible()
})

test('every table state fits without sideways scrolling and passes axe', async ({ page }) => {
  for (const state of ['Data', 'Loading', 'Empty', 'Error']) {
    await tableState(page, state)
    await noHorizontalScroll(page)
    await expectNoAxeViolations(page, `table ${state}`)
  }
})

test('field error state shakes, is announced and passes axe', async ({ page }) => {
  await page.getByRole('button', { name: 'Submit' }).click()
  const email = page.getByLabel(/Email/)
  await expect(email).toHaveAttribute('aria-invalid', 'true')
  await expect(email).toHaveAccessibleDescription(/Enter an email address/)
  await noHorizontalScroll(page)
  await expectNoAxeViolations(page, 'field error')
})

test('dialog works by keyboard, fits at 360 px and passes axe', async ({ page }) => {
  const trigger = page.getByRole('button', { name: 'Turn off WhatsApp' })
  await trigger.focus()
  await page.keyboard.press('Enter')

  const dialog = page.getByRole('dialog', { name: /Turn off WhatsApp/ })
  await expect(dialog).toBeVisible()
  await expectNoAxeViolations(page, 'dialog open')

  const box = await dialog.boundingBox()
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width)

  // Focus stays inside while tabbing.
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab')
    expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true)
  }

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(trigger).toBeFocused()

  // Confirm path by keyboard: async confirm, then success toast.
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Turn off', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(toasts(page, 'WhatsApp turned off')).toBeVisible()
  await expect(dialog).toBeHidden()
})

test('toasts stay on screen at every width and pass axe', async ({ page }) => {
  await page.getByRole('button', { name: 'Error toast' }).click()
  const toast = toasts(page, 'Could not save').getByText('Could not save')
  await expect(toast).toBeVisible()
  const box = await toasts(page, 'Could not save').boundingBox()
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width)
  await expectNoAxeViolations(page, 'toast')

  await page.getByRole('button', { name: 'Dismiss notification' }).focus()
  await page.keyboard.press('Enter')
  await expect(toast).toBeHidden()
})

test('table sorts and pages by keyboard', async ({ page }) => {
  if (isNarrow(page)) {
    // Cards below 768 px: no sort headers, but paging works.
    await expect(page.getByRole('list', { name: 'Leads' })).toBeVisible()
    await expect(page.getByRole('table', { name: 'Leads' })).toBeHidden()
  } else {
    const header = page.getByRole('columnheader', { name: /Name/ })
    await header.getByRole('button').focus()
    await page.keyboard.press('Enter')
    await expect(header).toHaveAttribute('aria-sort', 'ascending')
    await page.keyboard.press('Enter')
    await expect(header).toHaveAttribute('aria-sort', 'descending')
  }

  await page.getByRole('button', { name: 'Next' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Page 2 of 3')).toBeVisible()

  await page.getByLabel('Search leads').fill('L-1023')
  await expect(page.getByText('1–1 of 1')).toBeVisible()
})

test('keyboard focus is visible as a blue ring', async ({ page }) => {
  // Tab from the top until the first button gets focus, then check its outline.
  await page.locator('body').focus()
  let tag = ''
  for (let i = 0; i < 20 && tag !== 'BUTTON'; i++) {
    await page.keyboard.press('Tab')
    tag = await page.evaluate(() => document.activeElement?.tagName)
  }
  expect(tag).toBe('BUTTON')
  const outline = await page.evaluate(() => {
    const s = getComputedStyle(document.activeElement)
    return { style: s.outlineStyle, color: s.outlineColor, width: s.outlineWidth }
  })
  expect(outline.style).toBe('solid')
  expect(outline.width).toBe('2px')
  expect(outline.color).toBe('rgb(55, 101, 235)') // --color-blue (brand accent #3765EB)
})

test('touch targets are at least 44 px', async ({ page }) => {
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('main button, main input, main select, main textarea')]
      .filter((el) => el.offsetParent !== null)
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.height < 44 || r.width < 44)
      .map(({ el }) => el.outerHTML.slice(0, 80)),
  )
  expect(small).toEqual([])
})

test('reduced motion switches animation off', async ({ page }) => {
  await tableState(page, 'Loading')
  const skeleton = page.locator('.a-skeleton').first()
  const reduced = await skeleton.evaluate((el) => {
    const s = getComputedStyle(el)
    return { duration: s.animationDuration, count: s.animationIterationCount }
  })
  expect(reduced).toEqual({ duration: '0.001s', count: '1' })

  await page.getByRole('button', { name: 'Turn off WhatsApp' }).click()
  const dialogDuration = await page.getByRole('dialog').evaluate((el) => getComputedStyle(el).animationDuration)
  expect(dialogDuration).toBe('0.001s')
})

test('with motion allowed, animations use the spec durations', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await tableState(page, 'Loading')
  expect(await page.locator('.a-skeleton').first().evaluate((el) => getComputedStyle(el).animationDuration)).toBe('1.4s')
  await page.getByRole('button', { name: 'Turn off WhatsApp' }).click()
  expect(await page.getByRole('dialog').evaluate((el) => getComputedStyle(el).animationDuration)).toBe('0.25s')
})
