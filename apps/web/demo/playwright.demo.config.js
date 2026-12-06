import { defineConfig, devices } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const WEB_DIR = fileURLToPath(new URL('..', import.meta.url)) // servers run from apps/web

// Demo recording (plan Section 11, handoff page 13: "short demo recording").
//   npm run demo:record -w @pulse/web
// Plays one scripted walkthrough with video on, against a staging build and a fresh in-memory API
// with synthetic data only. The video is saved in apps/web/demo-output/ (ignored by Git): narrate
// or trim it before sharing.
const WEB = 4274
const API = 3201

export default defineConfig({
  testDir: '.',
  testMatch: 'walkthrough.demo.js',
  outputDir: '../demo-output',
  reporter: 'list',
  timeout: 5 * 60_000,
  expect: { timeout: 15_000 },
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://localhost:${WEB}`,
    viewport: { width: 1280, height: 800 },
    video: { mode: 'on', size: { width: 1280, height: 800 } },
    launchOptions: { slowMo: 250 },
  },
  webServer: [
    {
      command: 'npm run build -w @pulse/widget && node ../api/src/server.js',
      env: { API_PORT: String(API), DB_MEMORY: 'true' },
      url: `http://127.0.0.1:${API}/api/health`,
      cwd: WEB_DIR,
      reuseExistingServer: false,
    },
    {
      command: 'npx vite build --outDir dist-staging && node e2e/serve-staging.js',
      env: { SERVE: `${WEB}:${API}`, VITE_APP_ENV: 'staging' },
      url: `http://127.0.0.1:${WEB}/`,
      cwd: WEB_DIR,
      reuseExistingServer: false,
    },
  ],
})
