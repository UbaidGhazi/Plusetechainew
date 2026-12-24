import { existsSync } from 'node:fs'
import { defineConfig, devices, firefox, webkit } from '@playwright/test'

// Production build + real API (smoke and landing tests) and Vite dev server (dev-only /styleguide).
const PROD = 4173
const STAGING = 4174 // staging build: has /demo/client-site for the chat widget tests
const ACCEPT = 4175 // the same staging build, in front of the acceptance-test API
const DEV = 5174
const SERVER_START = 240_000 // the builds run at the same time and take over a minute on a slow machine
const API = 3101 // real API with an in-memory database, behind the preview server's /api proxy
const API_BROKEN = 3102 // second API with its own database and a broken chat provider (acceptance test 5)
const mobile360 = { ...devices['Desktop Chrome'], viewport: { width: 360, height: 740 }, hasTouch: true }
const APP_TESTS = /(smoke|landing|auth|leads|admin|app|solutions|assistant)\.spec\.js/
// Firefox and WebKit run when installed (npx playwright install firefox webkit); otherwise the
// suite says so and runs Chromium only.
const installed = (browser) => {
  try {
    return existsSync(browser.executablePath())
  } catch {
    return false
  }
}
const otherBrowsers = { firefox: installed(firefox), webkit: installed(webkit) }
if (!otherBrowsers.firefox || !otherBrowsers.webkit) {
  console.warn(`Skipping ${['firefox', 'webkit'].filter((b) => !otherBrowsers[b]).join(' and ')}: not installed (npx playwright install firefox webkit).`)
}
const apiEnv = { DB_MEMORY: 'true', INQUIRY_RATE_LIMIT_MAX: '100', AUTH_RATE_LIMIT_MAX: '1000', CHAT_RATE_LIMIT_MAX: '1000', DEMO_RATE_LIMIT_MAX: '1000', ASSISTANT_RATE_LIMIT_MAX: '1000', AGENT_RATE_LIMIT_MAX: '1000', ANTHROPIC_API_KEY: '', GEMINI_API_KEY: '' }

export default defineConfig({
  testDir: './e2e',
  reporter: 'list',
  // The dev server compiles pages on first request, which can take several seconds on a cold start.
  expect: { timeout: 10_000 },
  projects: [
    { name: 'desktop', testMatch: APP_TESTS, use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${PROD}` } },
    { name: 'mobile-360', testMatch: APP_TESTS, use: { ...mobile360, baseURL: `http://localhost:${PROD}` } },
    { name: 'widget-desktop', testMatch: 'widget.spec.js', use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${STAGING}` } },
    { name: 'widget-360', testMatch: 'widget.spec.js', use: { ...mobile360, baseURL: `http://localhost:${STAGING}` } },
    // Acceptance test 5 (cap and broken AI service) against its own API.
    { name: 'acceptance', testMatch: 'acceptance.spec.js', use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${ACCEPT}` } },
    // Acceptance test 10: every page by keyboard, at desktop and 360 px; landing page speed.
    { name: 'sweep-desktop', testMatch: 'sweep.spec.js', use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${PROD}` } },
    { name: 'sweep-360', testMatch: 'sweep.spec.js', use: { ...mobile360, baseURL: `http://localhost:${PROD}` } },
    // Spec 14 browsers: Firefox and Safari's engine (WebKit), desktop and phone.
    ...(otherBrowsers.firefox
      ? [
          { name: 'firefox', testMatch: /(smoke|landing|auth)\.spec\.js/, use: { ...devices['Desktop Firefox'], baseURL: `http://localhost:${PROD}` } },
          { name: 'widget-firefox', testMatch: 'widget.spec.js', use: { ...devices['Desktop Firefox'], baseURL: `http://localhost:${STAGING}` } },
        ]
      : []),
    ...(otherBrowsers.webkit
      ? [
          { name: 'webkit-iphone', testMatch: /(smoke|landing|auth)\.spec\.js/, use: { ...devices['iPhone 13'], baseURL: `http://localhost:${PROD}` } },
          { name: 'widget-webkit-iphone', testMatch: 'widget.spec.js', use: { ...devices['iPhone 13'], baseURL: `http://localhost:${STAGING}` } },
        ]
      : []),
    { name: 'styleguide-desktop', testMatch: 'styleguide.spec.js', use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${DEV}` } },
    { name: 'styleguide-360', testMatch: 'styleguide.spec.js', use: { ...mobile360, baseURL: `http://localhost:${DEV}` } },
    { name: 'mock-api', testMatch: 'mock-api.spec.js', use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${DEV}` } },
    // Checks the landing-page prerender against the production-mode build above.
    { name: 'prerender', testMatch: 'prerender.spec.js' },
  ],
  webServer: [
    {
      // The API serves the chat widget's files, so build them first.
      command: 'npm run build -w @pulse/widget && node ../api/src/server.js',
      env: { ...apiEnv, API_PORT: String(API) },
      url: `http://127.0.0.1:${API}/api/health`,
      timeout: SERVER_START,
      reuseExistingServer: false,
    },
    {
      // Test-only switch, refused in production: every chat answer fails.
      command: 'node ../api/src/server.js',
      env: { ...apiEnv, API_PORT: String(API_BROKEN), CHAT_PROVIDER: 'broken' },
      url: `http://127.0.0.1:${API_BROKEN}/api/health`,
      timeout: SERVER_START,
      reuseExistingServer: false,
    },
    {
      // Pre-rendered like a public launch build, so the landing tests and the speed check see what
      // visitors will get (--force: this build keeps the noindex tag).
      command: `npm run build && node scripts/prerender.js --force && npm run preview -- --port ${PROD} --strictPort`,
      env: { API_PORT: String(API) },
      port: PROD,
      timeout: SERVER_START,
      reuseExistingServer: !process.env.CI,
    },
    {
      // Vite allows one preview server per project, so this build has its own small server
      // (one per API: the main tests and the acceptance tests).
      command: 'npx vite build --outDir dist-staging && node e2e/serve-staging.js',
      env: { SERVE: `${STAGING}:${API},${ACCEPT}:${API_BROKEN}`, VITE_APP_ENV: 'staging' },
      url: `http://127.0.0.1:${ACCEPT}/`,
      timeout: SERVER_START,
      reuseExistingServer: !process.env.CI,
    },
    {
      // Mock API on, so the browser test can exercise the service worker.
      command: `npm run dev -- --port ${DEV} --strictPort`,
      env: { VITE_MOCK_API: 'true' },
      port: DEV,
      timeout: SERVER_START,
      reuseExistingServer: !process.env.CI,
    },
  ],
})
