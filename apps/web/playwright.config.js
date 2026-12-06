import { defineConfig, devices } from '@playwright/test'

// Production build + real API (smoke and landing tests) and Vite dev server (dev-only /styleguide).
const PROD = 4173
const STAGING = 4174 // staging build: has /demo/client-site for the chat widget tests
const DEV = 5174
const API = 3101 // real API with an in-memory database, behind the preview server's /api proxy
const mobile360 = { ...devices['Desktop Chrome'], viewport: { width: 360, height: 740 }, hasTouch: true }

export default defineConfig({
  testDir: './e2e',
  reporter: 'list',
  // The dev server compiles pages on first request, which can take several seconds on a cold start.
  expect: { timeout: 10_000 },
  projects: [
    { name: 'desktop', testMatch: /(smoke|landing|auth|leads|admin)\.spec\.js/, use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${PROD}` } },
    { name: 'mobile-360', testMatch: /(smoke|landing|auth|leads|admin)\.spec\.js/, use: { ...mobile360, baseURL: `http://localhost:${PROD}` } },
    { name: 'widget-desktop', testMatch: 'widget.spec.js', use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${STAGING}` } },
    { name: 'widget-360', testMatch: 'widget.spec.js', use: { ...mobile360, baseURL: `http://localhost:${STAGING}` } },
    { name: 'styleguide-desktop', testMatch: 'styleguide.spec.js', use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${DEV}` } },
    { name: 'styleguide-360', testMatch: 'styleguide.spec.js', use: { ...mobile360, baseURL: `http://localhost:${DEV}` } },
    { name: 'mock-api', testMatch: 'mock-api.spec.js', use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${DEV}` } },
  ],
  webServer: [
    {
      // The API serves the chat widget's files, so build them first.
      command: 'npm run build -w @pulse/widget && node ../api/src/server.js',
      env: { API_PORT: String(API), DB_MEMORY: 'true', INQUIRY_RATE_LIMIT_MAX: '100', AUTH_RATE_LIMIT_MAX: '1000', CHAT_RATE_LIMIT_MAX: '1000' },
      url: `http://127.0.0.1:${API}/api/health`,
      reuseExistingServer: false,
    },
    {
      command: `npm run build && npm run preview -- --port ${PROD} --strictPort`,
      env: { API_PORT: String(API) },
      port: PROD,
      reuseExistingServer: !process.env.CI,
    },
    {
      // Vite allows one preview server per project, so this build has its own small server.
      command: 'npx vite build --outDir dist-staging && node e2e/serve-staging.js',
      env: { API_PORT: String(API), PORT: String(STAGING), VITE_APP_ENV: 'staging' },
      url: `http://127.0.0.1:${STAGING}/`,
      reuseExistingServer: !process.env.CI,
    },
    {
      // Mock API on, so the browser test can exercise the service worker.
      command: `npm run dev -- --port ${DEV} --strictPort`,
      env: { VITE_MOCK_API: 'true' },
      port: DEV,
      reuseExistingServer: !process.env.CI,
    },
  ],
})
