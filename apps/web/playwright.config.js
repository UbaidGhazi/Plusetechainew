import { defineConfig, devices } from '@playwright/test'

// Production build (smoke tests) and Vite dev server (dev-only /styleguide).
const PROD = 4173
const DEV = 5174
const mobile360 = { ...devices['Desktop Chrome'], viewport: { width: 360, height: 740 }, hasTouch: true }

export default defineConfig({
  testDir: './e2e',
  reporter: 'list',
  projects: [
    { name: 'desktop', testMatch: 'smoke.spec.js', use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${PROD}` } },
    { name: 'mobile-360', testMatch: 'smoke.spec.js', use: { ...mobile360, baseURL: `http://localhost:${PROD}` } },
    { name: 'styleguide-desktop', testMatch: 'styleguide.spec.js', use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${DEV}` } },
    { name: 'styleguide-360', testMatch: 'styleguide.spec.js', use: { ...mobile360, baseURL: `http://localhost:${DEV}` } },
  ],
  webServer: [
    {
      command: `npm run build && npm run preview -- --port ${PROD} --strictPort`,
      port: PROD,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: `npm run dev -- --port ${DEV} --strictPort`,
      port: DEV,
      reuseExistingServer: !process.env.CI,
    },
  ],
})
