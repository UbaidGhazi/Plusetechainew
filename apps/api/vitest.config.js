import { defineConfig } from 'vitest/config'

// Each test file starts its own in-memory Postgres (PGlite), which is CPU-heavy to boot. With
// every file at once a slower machine timed out in setup, so run two at a time.
export default defineConfig({
  test: {
    maxWorkers: 2,
    hookTimeout: 120_000,
  },
})
