import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { msw } from 'msw/vite'

const apiTarget = `http://localhost:${process.env.API_PORT || 3001}`

export default defineConfig(({ command }) => ({
  plugins: [
    react(),
    tailwindcss(),
    // Mock API worker script (src/mocks): dev server only, so it never ships in a build.
    command === 'serve' && msw({ mode: 'worker-only' }),
  ].filter(Boolean),
  server: {
    // Same-site in dev so HTTP-only cookies work.
    proxy: { '/api': { target: apiTarget } },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
    include: ['src/**/*.test.{js,jsx}'],
  },
}))
